/**
 * 「让他拍照」：向角色发一次内部委托，让 TA 读取最近的对话/记忆，
 * 产出 1) 自己想拍的照片的提示词 2) 参考图模式 3) 想对用户说的话。
 *
 * 不写入聊天记录；只借用现有 ContextBuilder 统一装配角色人格/记忆/世界书。
 */
import type { APIConfig, CharacterProfile, Message, UserProfile } from '../types';
import { DB } from './db';
import { ContextBuilder } from './context';
import { extractContent, safeFetchJson } from './safeApi';

export type PhotoRefsMode = 'self' | 'both' | 'user' | 'none';

export interface CharacterPhotoIdea {
  prompt: string;
  refs: PhotoRefsMode;
  caption: string;
  /** 实际送给 LLM 的近期上下文快照，调试用 */
  recentMessageCount: number;
}

function formatRecentMessages(messages: Message[], char: CharacterProfile, user: UserProfile): string {
  return messages.slice(-20).map(m => {
    const speaker = m.role === 'user' ? (user.name || '用户') : (m.role === 'assistant' ? char.name : '系统');
    let content = '';
    if (m.type === 'image') content = '[一张图片]';
    else if (m.type === 'emoji') content = '[表情]';
    else if (m.type !== 'text') content = `[${m.type}] ${m.content || ''}`;
    else content = m.content || '';
    content = content.replace(/\s+/g, ' ').trim().slice(0, 280);
    return `${speaker}：${content}`;
  }).join('\n');
}

function formatRecentMemories(char: CharacterProfile): string {
  const parts: string[] = [];
  const memories = [...(char.memories || [])].slice(-12);
  for (const mem of memories) {
    const text = String((mem as any).summary || (mem as any).content || '').replace(/\s+/g, ' ').trim();
    if (text) parts.push(`- ${(mem as any).date || ''} ${text.slice(0, 300)}`.trim());
  }
  const refined = char.refinedMemories || {};
  const refinedValues = Object.values(refined).filter((v): v is string => typeof v === 'string' && v.trim() !== '').slice(-4);
  for (const value of refinedValues) parts.push(`- [精炼记忆] ${value.replace(/\s+/g, ' ').trim().slice(0, 500)}`);
  return parts.join('\n');
}

function parsePhotoIdea(raw: string): Pick<CharacterPhotoIdea, 'prompt' | 'refs' | 'caption'> {
  let text = (raw || '').trim();
  // 去掉 ```json ... ``` 外壳
  text = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  let obj: any = null;
  if (start >= 0 && end > start) {
    try { obj = JSON.parse(text.slice(start, end + 1)); } catch { obj = null; }
  }
  if (!obj) {
    // 模型偶发不按 JSON 输出：把整段当作画面描述，避免整次委托白等
    obj = { prompt: text, refs: 'self', caption: '' };
  }
  const prompt = String(obj.prompt || obj.description || '').trim();
  if (!prompt) throw new Error('角色没有给出可用的拍照想法，请再试一次');
  const rawRefs = String(obj.refs || obj.references || 'self').toLowerCase();
  const refs: PhotoRefsMode = rawRefs === 'both' || rawRefs === 'user' || rawRefs === 'none' ? rawRefs : 'self';
  return { prompt, refs, caption: String(obj.caption || obj.message || '').trim() };
}

/**
 * 点击「让他拍照」时调用。
 * 使用用户当前对话 API（apiConfig），调用角色上下文 + 最近 20 条聊天 + 最近记忆，
 * 让角色写出拍照提示词。若模型配置缺失会抛出可读的错误。
 */
export async function createCharacterPhotoIdea(params: {
  char: CharacterProfile;
  user: UserProfile;
  apiConfig: APIConfig;
  signal?: AbortSignal;
}): Promise<CharacterPhotoIdea> {
  const { char, user, apiConfig, signal } = params;
  if (!apiConfig?.baseUrl || !apiConfig?.apiKey || !apiConfig?.model) {
    throw new Error('请先配置聊天 API（设置 → API 设置），「让他拍照」需要角色先构思画面。');
  }
  let recent: Message[] = [];
  try { recent = await DB.getRecentMessagesByCharId(char.id, 20); } catch { recent = []; }
  const recentText = formatRecentMessages(recent, char, user) || '（暂时没有最近的聊天记录）';
  const memoryText = formatRecentMemories(char) || '（暂时没有可读的近期记忆）';

  const task = `（这不是一条普通的聊天回复。这是用户点击「爱巢 · 让他拍照」后发给你的一个内部拍照委托。）

现在请你从 ${char.name} 自己的视角，拍一张你此刻最想拍的照片。请认真翻看你最近的对话与记忆，让照片里的地点、物件、动作、时间感或情绪来自你真实的近期经历，而不是随机摆拍。

最近对话（可能不全）：
${recentText}

你最近的记忆：
${memoryText}

请只输出一个 JSON 对象，不要输出 markdown 或多余解释：
{"prompt":"用于 AI 生图的详细中文画面描述，写清场景、你的动作/表情、服装、构图、光线、镜头感","refs":"self 或 both 或 user 或 none","caption":"一句你想对 ${user.name || '用户'} 说的、发这张照片时自然说出的话（没有就给空字符串）"}

说明：
- refs=self：照片里有你自己（你会用自己上传的锁脸参考照）；
- refs=both：画面里有你和 ${user.name || '用户'} 两个人同框；
- refs=user：只拍对方；
- refs=none：只拍风景/物品，不需要人脸参考。
- prompt 只描述画面本身，不要写「生成一张」「请画」等元指令；不要输出任何图片链接。
- caption 要像你平时说话，不要解释 JSON 或任务。`;

  // 不要把别的 App 留在共享对象上的记忆宫殿召回带进来：显式清空后再走统一上下文管线。
  const contextChar = { ...char, memoryPalaceInjection: '', roomPlatesInjection: '' };
  const messages = await ContextBuilder.buildCharacterRequest(
    { char: contextChar, user, scene: 'chat.private', includeDetailedMemories: true },
    [{ role: 'user', content: task }],
  );

  const baseUrl = apiConfig.baseUrl.replace(/\/+$/, '');
  const url = /\/chat\/completions$/.test(baseUrl) ? baseUrl : `${baseUrl}/chat/completions`;
  const data = await safeFetchJson(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiConfig.apiKey}`,
    },
    body: JSON.stringify({
      model: apiConfig.model,
      messages,
      temperature: 0.85,
      max_tokens: 1200,
      stream: false,
    }),
    signal,
  }, 0, 0, {
    appId: 'love_nest',
    appName: '爱巢',
    charId: char.id,
    charName: char.name,
    purpose: '让他拍照 · 构思照片提示词',
  });

  const raw = extractContent(data);
  if (!raw || !raw.trim()) {
    throw new Error('角色没有返回拍照想法。可以换一个支持对话的模型后重试。');
  }
  const parsed = parsePhotoIdea(raw);
  return { ...parsed, recentMessageCount: recent.length };
}
