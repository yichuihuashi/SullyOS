/**
 * 爱巢 · 生图内核（SullyOS 自用二改）
 *
 * 所有入口（角色主动、聊天框手动、爱巢手动、让他拍照）都只调用这里：
 *   - Gemini 原生 generateContent：支持多张参考图 inlineData，锁脸走参考图。
 *   - OpenAI 兼容 / OpenRouter 多模态 chat/completions：参考图走 image_url。
 *
 * 配置保存在 localStorage 的独立 key，不动 APIConfig / 不参与对话 API 归一化。
 */
import type { CharacterProfile, UserProfile } from '../types';
import { blobToDataUrl, dataUrlToBlob, putImageBlobDeduped, resolveRefToDataUrl } from './blobRef';
import { safeFetchJson } from './safeApi';

export type ImageGenProvider = 'gemini' | 'openai-chat';

export interface ImageGenConfig {
  provider: ImageGenProvider;
  baseUrl: string;
  apiKey: string;
  model: string;
  /** 全局正向系统提示词：每次调用都会拼在最前面 */
  positivePrompt: string;
  /** 全局负向系统提示词：每次都作为「避免」追加（Gemini 没有独立 negative_prompt 参数） */
  negativePrompt: string;
  /** 画面比例，例：1:1 / 3:4 / 4:3 / 9:16 / 16:9 */
  aspectRatio: string;
}

export const IMAGE_GEN_CONFIG_STORAGE_KEY = 'sully_image_gen_config_v1';
export const IMAGE_GEN_ASPECT_RATIOS = ['1:1', '3:4', '4:3', '9:16', '16:9'] as const;

export const DEFAULT_IMAGE_GEN_CONFIG: ImageGenConfig = {
  provider: 'gemini',
  baseUrl: 'https://generativelanguage.googleapis.com',
  apiKey: '',
  model: 'gemini-2.5-flash-image',
  positivePrompt: '',
  negativePrompt: '',
  aspectRatio: '1:1',
};

function asString(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback;
}

function normalizeConfig(raw: any): ImageGenConfig {
  const provider: ImageGenProvider = raw?.provider === 'openai-chat' ? 'openai-chat' : 'gemini';
  const defaultBase = provider === 'gemini'
    ? DEFAULT_IMAGE_GEN_CONFIG.baseUrl
    : 'https://openrouter.ai/api/v1';
  const defaultModel = provider === 'gemini'
    ? DEFAULT_IMAGE_GEN_CONFIG.model
    : 'google/gemini-2.5-flash-image';
  return {
    provider,
    baseUrl: asString(raw?.baseUrl, defaultBase).trim() || defaultBase,
    apiKey: asString(raw?.apiKey, '').trim(),
    model: asString(raw?.model, defaultModel).trim() || defaultModel,
    positivePrompt: asString(raw?.positivePrompt, ''),
    negativePrompt: asString(raw?.negativePrompt, ''),
    aspectRatio: asString(raw?.aspectRatio, '1:1').trim() || '1:1',
  };
}

export function loadImageGenConfig(): ImageGenConfig {
  if (typeof localStorage === 'undefined') return { ...DEFAULT_IMAGE_GEN_CONFIG };
  try {
    const raw = localStorage.getItem(IMAGE_GEN_CONFIG_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_IMAGE_GEN_CONFIG };
    return normalizeConfig(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_IMAGE_GEN_CONFIG };
  }
}

export function saveImageGenConfig(config: ImageGenConfig): void {
  const normalized = normalizeConfig(config);
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(IMAGE_GEN_CONFIG_STORAGE_KEY, JSON.stringify(normalized));
  }
}

export function isImageGenConfigured(config: ImageGenConfig = loadImageGenConfig()): boolean {
  return !!(config.baseUrl.trim() && config.model.trim() && config.apiKey.trim());
}

export interface ImageGenReference {
  /** 给模型看的名字，例如「沈稚（角色本人）」 */
  label: string;
  role: 'character' | 'user';
  /** blobref 令牌 / data URL / http(s) URL */
  image: string;
}

export interface ImageGenRequest {
  prompt: string;
  references?: ImageGenReference[];
  aspectRatio?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface ImageGenResult {
  dataUrl: string;
  text: string;
  finalPrompt: string;
  references: ImageGenReference[];
  config: ImageGenConfig;
}

/** 拼接全局正向提示词 + 本次画面描述 + 锁脸说明 + 全局负向提示词。 */
export function buildImageGenFinalPrompt(config: ImageGenConfig, prompt: string, references: ImageGenReference[]): string {
  const sections: string[] = [];
  const positive = config.positivePrompt.trim();
  if (positive) sections.push(`【全局正向系统提示词 · 每次生图固定遵守】\n${positive}`);
  const scene = prompt.trim();
  if (scene) sections.push(`【本次画面描述】\n${scene}`);

  if (references.length > 0) {
    const roster = references.map((r, i) => `图${i + 1}=${r.label}`).join('；');
    sections.push(
      `【锁脸参考图 · 最高优先级】\n` +
      `已附带 ${references.length} 张清晰人脸参考图（${roster}）。` +
      `请把这些参考图作为人物面部身份的唯一依据：严格保持每张脸的五官、脸型、脸宽与比例、眼睛、鼻子、嘴唇、肤色、发型发色与年龄特征一致。` +
      `不要换脸、不要让人物变成另一副长相、不要把两张脸融合成同一张脸、不要用你的先验长相覆盖参考图。` +
      `如果画面同时出现多人，请让图1的人物对应 ${references[0].label}${references[1] ? `、图2对应 ${references[1].label}` : ''}，彼此身份保持独立、不要互换。` +
      `如果画面只需要其中一人，就只采用对应那人的参考图特征。\n` +
      `参考图中人物脸部的身份一致性，高于画风、氛围和画面装饰的发挥。`
    );
  }

  const negative = config.negativePrompt.trim();
  if (negative) {
    sections.push(`【全局负向系统提示词 · 必须避免】\n以下内容不要出现在成图中：${negative}`);
  }
  return sections.join('\n\n');
}

async function toDataUrl(value: string): Promise<string> {
  const v = value.trim();
  if (!v) throw new Error('参考图内容为空');
  if (v.startsWith('data:')) return v;
  if (v.startsWith('blobref:')) {
    const resolved = await resolveRefToDataUrl(v);
    if (!resolved) throw new Error('锁脸参考图已丢失，请重新到档案里上传');
    return resolved;
  }
  if (/^https?:\/\//i.test(v)) {
    const res = await fetch(v);
    if (!res.ok) throw new Error(`读取远程参考图失败：HTTP ${res.status}`);
    return blobToDataUrl(await res.blob());
  }
  throw new Error('不支持的参考图格式：请上传本地照片或使用 blobref/data URL');
}

function parseBase64DataUrl(dataUrl: string): { mimeType: string; base64: string } {
  const m = /^data:([^;,]+)(;base64)?,([\s\S]*)$/i.exec(dataUrl);
  if (!m) throw new Error('生图接口返回的图片不是合法的 data URL');
  if (!m[2]) throw new Error('图片 data URL 缺少 base64 编码');
  return { mimeType: m[1] || 'image/png', base64: m[3] };
}

function extractApiErrorMessage(data: any, rawText: string, status: number): string {
  const err = data?.error;
  const maybe = (typeof err === 'string' ? err : err?.message) || data?.message || data?.detail || '';
  if (maybe) return String(maybe);
  const t = rawText.trim();
  if (t) return `HTTP ${status}：${t.slice(0, 300)}`;
  return `HTTP ${status}`;
}

async function postJson(url: string, init: RequestInit, meta: any, timeoutMs: number): Promise<any> {
  try {
    return await safeFetchJson(url, init, 0, timeoutMs, meta);
  } catch (error: any) {
    // safeFetchJson 抛出的信息已经带 HTTP 状态/上游消息；补上用户能执行的提示。
    const msg = error instanceof Error ? error.message : String(error);
    if (/timeout|超时|aborted/i.test(msg)) {
      throw new Error(`生图请求超时（${Math.round(timeoutMs / 1000)} 秒）。可以稍后重试，或换更快的模型/中转。`);
    }
    throw new Error(msg);
  }
}

function isLikelyHttpUrl(s: string): boolean {
  return /^https?:\/\//i.test(s);
}

function collectUrlsFromImagePart(value: any, out: string[]): void {
  if (!value) return;
  if (typeof value === 'string') {
    if (value.startsWith('data:image/') || isLikelyHttpUrl(value)) out.push(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const v of value) collectUrlsFromImagePart(v, out);
    return;
  }
  if (value.url) collectUrlsFromImagePart(value.url, out);
  if (value.image_url) collectUrlsFromImagePart(value.image_url, out);
  if (value.image) collectUrlsFromImagePart(value.image, out);
  if (value.b64_json && typeof value.b64_json === 'string') out.push(`data:image/png;base64,${value.b64_json}`);
}

function extractOpenAIImage(data: any): { imageUrl: string; text: string } {
  const choice = data?.choices?.[0];
  const message = choice?.message || choice?.delta || {};
  const out: string[] = [];
  collectUrlsFromImagePart(message.images, out);
  if (Array.isArray(message.content)) {
    for (const part of message.content) {
      const type = String(part?.type || '');
      if (type.includes('image')) collectUrlsFromImagePart(part, out);
      if (typeof part?.text === 'string') { /* text collected below */ }
    }
  }
  const textParts = Array.isArray(message.content)
    ? message.content.map((p: any) => (typeof p?.text === 'string' ? p.text : '')).filter(Boolean)
    : (typeof message.content === 'string' ? [message.content] : []);
  if (typeof message.content === 'string') {
    const content = message.content;
    const markdownImages = [...content.matchAll(/!\[[^\]]*\]\(([^)\s]+)\)/g)].map(m => m[1]);
    for (const u of markdownImages) collectUrlsFromImagePart(u, out);
    const dataUrls = [...content.matchAll(/data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=\s]+/g)].map(m => m[0]);
    for (const u of dataUrls) out.push(u);
  }
  if (Array.isArray(data?.data)) collectUrlsFromImagePart(data.data, out);
  const imageUrl = out.find(Boolean) || '';
  return { imageUrl, text: textParts.join('\n').trim() };
}

async function callGemini(config: ImageGenConfig, finalPrompt: string, refsDataUrls: string[], aspectRatio: string, signal?: AbortSignal, timeoutMs = 120000): Promise<ImageGenResult> {
  const base = config.baseUrl.trim().replace(/\/+$/, '');
  const hasVersion = /\/v1(?:alpha|beta)?(?:\/|$)/.test(base);
  const url = hasVersion
    ? `${base}/models/${encodeURIComponent(config.model)}:generateContent`
    : `${base}/v1beta/models/${encodeURIComponent(config.model)}:generateContent`;

  const parts: any[] = [{ text: finalPrompt }];
  for (const durl of refsDataUrls) {
    const { mimeType, base64 } = parseBase64DataUrl(durl);
    parts.push({ inlineData: { mimeType, data: base64 } });
  }
  const generationConfig: any = { responseModalities: ['TEXT', 'IMAGE'] };
  if (aspectRatio) generationConfig.imageConfig = { aspectRatio };

  const data = await postJson(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': config.apiKey,
    },
    body: JSON.stringify({
      contents: [{ role: 'user', parts }],
      generationConfig,
    }),
    signal,
  }, { appId: 'love_nest', appName: '爱巢', purpose: 'AI 生图 · Gemini' }, timeoutMs);

  if (data?.error) throw new Error(extractApiErrorMessage(data, JSON.stringify(data).slice(0, 300), 400));
  const candidate = data?.candidates?.[0];
  const respParts = candidate?.content?.parts || [];
  let imageUrl = '';
  const texts: string[] = [];
  for (const part of respParts) {
    const inline = part?.inlineData || part?.inline_data;
    if (inline?.data) {
      imageUrl = `data:${inline.mimeType || inline.mime_type || 'image/png'};base64,${inline.data}`;
    }
    if (typeof part?.text === 'string') texts.push(part.text);
  }
  const text = texts.join('\n').trim();
  if (!imageUrl) {
    const block = data?.promptFeedback?.blockReason;
    const finish = candidate?.finishReason;
    const detail = text || `finishReason=${finish || 'unknown'}${block ? `, blockReason=${block}` : ''}`;
    throw new Error(`生图模型没有返回图片：${detail.slice(0, 400)}`);
  }
  return { dataUrl: imageUrl, text, finalPrompt, references: [], config };
}

async function callOpenAIChat(config: ImageGenConfig, finalPrompt: string, refsDataUrls: string[], aspectRatio: string, signal?: AbortSignal, timeoutMs = 120000): Promise<ImageGenResult> {
  const base = config.baseUrl.trim().replace(/\/+$/, '');
  const url = /\/chat\/completions$/.test(base) ? base : `${base}/chat/completions`;
  const content: any[] = [{ type: 'text', text: finalPrompt }];
  for (const durl of refsDataUrls) {
    content.push({ type: 'image_url', image_url: { url: durl } });
  }
  const body: any = {
    model: config.model,
    messages: [{ role: 'user', content }],
    stream: false,
    modalities: ['image', 'text'],
  };
  if (aspectRatio) body.image_config = { aspect_ratio: aspectRatio };

  const data = await postJson(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${config.apiKey}`,
      'HTTP-Referer': typeof location !== 'undefined' ? location.origin : 'http://localhost',
      'X-Title': 'SullyOS LoveNest',
    },
    body: JSON.stringify(body),
    signal,
  }, { appId: 'love_nest', appName: '爱巢', purpose: 'AI 生图 · OpenAI 兼容' }, timeoutMs);

  if (data?.error) throw new Error(extractApiErrorMessage(data, JSON.stringify(data).slice(0, 300), 400));
  const { imageUrl, text } = extractOpenAIImage(data);
  if (!imageUrl) {
    const raw = data?.choices?.[0]?.message?.content;
    const detail = text || (typeof raw === 'string' ? raw : '') || '接口未返回图片字段';
    throw new Error(`生图模型没有返回图片：${String(detail).slice(0, 400)}`);
  }
  const normalized = imageUrl.startsWith('data:') ? imageUrl : await toDataUrl(imageUrl);
  return { dataUrl: normalized, text, finalPrompt, references: [], config };
}

/**
 * 核心入口：带参考图上传与全局正/负向系统提示词。
 * 返回 dataUrl；调用方用 storeGeneratedImage() 转成 blobref 后存入消息或爱巢。
 */
export async function generateImage(request: ImageGenRequest, overrideConfig?: ImageGenConfig): Promise<ImageGenResult> {
  const config = overrideConfig ? normalizeConfig(overrideConfig) : loadImageGenConfig();
  if (!isImageGenConfigured(config)) {
    throw new Error('还没有配置生图接口。请到「爱巢 → 生图设置」填写 API Key、接口地址和模型名。');
  }
  const prompt = request.prompt.trim();
  if (!prompt) throw new Error('请先输入提示词');
  const references = (request.references || []).filter(r => r && r.image && r.image.trim());
  const finalPrompt = buildImageGenFinalPrompt(config, prompt, references);
  const aspectRatio = (request.aspectRatio || config.aspectRatio || '1:1').trim();
  const timeoutMs = request.timeoutMs ?? 300000;

  // 参考图先全部转成 data URL。任何一张读取失败都在发请求前明确报错，绝不悄悄丢图。
  const refsDataUrls: string[] = [];
  for (const ref of references) refsDataUrls.push(await toDataUrl(ref.image));

  const result = config.provider === 'gemini'
    ? await callGemini(config, finalPrompt, refsDataUrls, aspectRatio, request.signal, timeoutMs)
    : await callOpenAIChat(config, finalPrompt, refsDataUrls, aspectRatio, request.signal, timeoutMs);
  return { ...result, references };
}

/** 将生图返回的 data URL 存进 blob_assets，返回短令牌。与聊天图片、相册共用同一套 blobref。 */
export async function storeGeneratedImage(dataUrl: string): Promise<string> {
  const blob = dataUrlToBlob(dataUrl);
  const { token } = await putImageBlobDeduped(blob);
  return token;
}

/** 生图设置 →「测试生图」固定发送的默认提示词。测试结果不保存，只用来验证接口是否可用。 */
export const DEFAULT_IMAGE_GEN_TEST_PROMPT = '请生成一张卧室照';

/**
 * 生图设置 →「拉取模型列表」。
 * - Gemini 原生：GET /v1beta/models（列出支持 generateContent 的模型；含 image / imagen / banana 的排在前面）
 * - OpenAI 兼容 / OpenRouter：GET /models（兼容 /v1/models 与无版本前缀的 Base URL）
 * 返回纯模型名数组；失败时抛出可读错误。
 */
export async function fetchImageGenModels(overrideConfig?: ImageGenConfig): Promise<string[]> {
  const config = overrideConfig ? normalizeConfig(overrideConfig) : loadImageGenConfig();
  if (!config.baseUrl.trim() || !config.apiKey.trim()) {
    throw new Error('请先填写接口地址和 API Key，再拉取模型列表。');
  }
  const meta = { appId: 'love_nest', appName: '爱巢', purpose: '拉取生图模型列表' };
  const sortImageFirst = (ids: string[]): string[] => {
    const unique = [...new Set(ids.filter(Boolean))];
    const isImage = (id: string) => /image|imagen|banana|flux|seedream|kolors|wanx|doubao/i.test(id);
    return [...unique.filter(isImage).sort((a, b) => a.localeCompare(b)), ...unique.filter(id => !isImage(id)).sort((a, b) => a.localeCompare(b))];
  };

  if (config.provider === 'gemini') {
    const base = config.baseUrl.trim().replace(/\/+$/, '');
    const root = /\/v1(?:alpha|beta)?(?:\/|$)/.test(base) ? base : `${base}/v1beta`;
    const headers = { 'x-goog-api-key': config.apiKey };
    const ids: string[] = [];
    let pageToken = '';
    for (let page = 0; page < 5; page++) {
      const url = `${root}/models?pageSize=1000${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`;
      const data = await safeFetchJson(url, { method: 'GET', headers }, 0, 30000, meta);
      for (const m of (data?.models || [])) {
        const name = String(m?.name || '').replace(/^models\//, '');
        const methods = m?.supportedGenerationMethods;
        if (!name) continue;
        if (Array.isArray(methods) && !methods.includes('generateContent')) continue;
        ids.push(name);
      }
      pageToken = String(data?.nextPageToken || '');
      if (!pageToken) break;
    }
    const result = sortImageFirst(ids);
    if (!result.length) throw new Error('接口返回了空的模型列表。');
    return result;
  }

  const base = config.baseUrl.trim().replace(/\/+$/, '').replace(/\/chat\/completions$/, '');
  const candidates = /\/v\d+(?:\.\d+)?$/.test(base)
    ? [`${base}/models`]
    : [`${base}/models`, `${base}/v1/models`];
  let lastError: unknown = null;
  for (const url of candidates) {
    try {
      const data = await safeFetchJson(url, {
        method: 'GET',
        headers: { 'Authorization': `Bearer ${config.apiKey}` },
      }, 0, 30000, meta);
      const rows: any[] = Array.isArray(data?.data) ? data.data
        : Array.isArray(data?.models) ? data.models : [];
      const ids = sortImageFirst(rows.map((m: any) => typeof m === 'string' ? m : String(m?.id || m?.name || '')));
      if (ids.length) return ids;
    } catch (error) {
      lastError = error;
    }
  }
  const detail = lastError instanceof Error ? `：${lastError.message}` : '';
  throw new Error(`拉取模型列表失败${detail}。也可以手动填写模型名。`);
}

/**
 * 生图设置 →「测试生图」：固定用默认提示词生成一张卧室照。
 * 只返回结果给设置页预览，绝不写入聊天或爱巢相册（不调用 storeGeneratedImage）。
 */
export async function testImageGenGeneration(overrideConfig?: ImageGenConfig): Promise<ImageGenResult> {
  const config = overrideConfig ? normalizeConfig(overrideConfig) : loadImageGenConfig();
  return generateImage({ prompt: DEFAULT_IMAGE_GEN_TEST_PROMPT, references: [] }, config);
}

/** 按「参考图模式」从角色/用户档案收集参考图。auto = 谁有清晰照就带谁（角色在前、用户在后）。 */
export function resolveImageReferences(
  mode: 'auto' | 'self' | 'user' | 'both' | 'none',
  char?: CharacterProfile | null,
  user?: UserProfile | null,
): ImageGenReference[] {
  if (mode === 'none') return [];
  const refs: ImageGenReference[] = [];
  const wantChar = mode === 'auto' || mode === 'self' || mode === 'both';
  const wantUser = mode === 'auto' || mode === 'user' || mode === 'both';
  if (wantChar && char?.faceRefImage) {
    refs.push({ label: `${char.name || '角色'}（角色本人）`, role: 'character', image: char.faceRefImage });
  }
  if (wantUser && user?.faceRefImage) {
    refs.push({ label: `${user.name || '我'}（用户本人）`, role: 'user', image: user.faceRefImage });
  }
  return refs;
}

export interface ImageGenTagRequest {
  prompt: string;
  mode: 'auto' | 'self' | 'user' | 'both' | 'none';
}

/**
 * 从角色回复里抽取生图指令：
 *   [[GEN_IMAGE: 画面描述 | self]]
 * mode 省略 = auto；self=只拍角色，user=只拍用户，both=两人同框，none=纯景物。
 * 解析失败 / 空 prompt 的标签会被静默剥掉，不打断聊天。
 */
export function extractImageGenDirectives(text: string): { cleaned: string; requests: ImageGenTagRequest[] } {
  const requests: ImageGenTagRequest[] = [];
  const src = typeof text === 'string' ? text : '';
  const re = /\[\[\s*GEN_IMAGE\s*[:：]([\s\S]*?)\]\]/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(src)) !== null) {
    const body = (match[1] || '').trim();
    if (!body) continue;
    const pieces = body.split('|').map(s => s.trim());
    let mode: ImageGenTagRequest['mode'] = 'auto';
    const tail = (pieces[pieces.length - 1] || '').toLowerCase();
    if (tail === 'auto' || tail === 'self' || tail === 'user' || tail === 'both' || tail === 'none') {
      mode = tail;
      pieces.pop();
    }
    const prompt = pieces.join(' | ').trim();
    if (prompt) requests.push({ prompt, mode });
  }
  const cleaned = src.replace(re, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return { cleaned, requests };
}

/** 流式预览用：连尚未闭合的 [[GEN_IMAGE: 起始标签也藏起来，避免半截控制标签在气泡里闪。 */
export function stripImageGenFromStreamPreview(text: string): string {
  const src = typeof text === 'string' ? text : '';
  const cleaned = extractImageGenDirectives(src).cleaned;
  const openAt = cleaned.search(/\[\[\s*GEN_IMAGE\s*[:：]/i);
  return openAt >= 0 ? cleaned.slice(0, openAt).trimEnd() : cleaned;
}

/** 注入私聊系统提示：告诉角色什么时候可以发图、标签格式与参考图模式。仅在生图已配置时生效。 */
export function buildImageGenChatGuide(char: CharacterProfile, user: UserProfile): string {
  const config = loadImageGenConfig();
  if (!isImageGenConfigured(config)) return '';
  const charRef = char?.faceRefImage ? '已上传' : '未上传';
  const userRef = user?.faceRefImage ? '已上传' : '未上传';
  return `\n\n### 生图能力（可用；只在真的想给 TA 看一张图时用）
你有一个真实可用的生图工具。当聊天语境里你确实想发一张照片/画面（例如分享自拍、你们的合照、窗外的景色、你做的饭）时，不要假装发了图，也不要输出 base64 / 图片 URL；请在回复的最后另起一行，写一个生图指令标签：
[[GEN_IMAGE: 详细的画面描述 | 模式]]
- 画面描述：用具体、可拍摄的中文描述场景、人物动作/表情、服装、构图、光线、镜头景深和风格。不要写「请生成」「画一张」这类元指令。
- 模式（四选一）：self = 画面里只有你自己；both = 你和 ${user.name || '用户'} 两人同框；user = 只有对方；none = 纯景物/物品，不需要人脸参考。不确定时写 auto。
- 系统会自动把档案里的锁脸参考照上传给生图接口：当前角色参考照：${charRef}；用户参考照：${userRef}。你不需要也不要在标签里写图片地址。
- 参考图模式必须与画面相符：若画面只有你自己用 self，两人同框用 both，只拍对方用 user，纯景物用 none。
- 每次回复最多写一个 [[GEN_IMAGE: ...]]。普通闲聊、问答、安慰时不要发图；只有当你真的有一张想分享的画面时才使用。标签会自动变成一条图片消息发出去，不需要你解释它。`;
}

/** 角色图：自动选择参考图并走 generateImage。 */
export async function generateCharacterImage(params: {
  char: CharacterProfile;
  user: UserProfile;
  prompt: string;
  mode?: ImageGenTagRequest['mode'];
  signal?: AbortSignal;
}): Promise<ImageGenResult> {
  const mode = params.mode || 'auto';
  const references = resolveImageReferences(mode, params.char, params.user);
  return generateImage({ prompt: params.prompt, references, signal: params.signal });
}

export function describeImageGenError(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error || '生图失败');
}
