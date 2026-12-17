import React, { useEffect, useMemo, useState } from 'react';
import type { ImageGenConfig, ImageGenProvider, ImageGenResult } from '../../utils/imageGenService';
import {
  DEFAULT_IMAGE_GEN_CONFIG,
  DEFAULT_IMAGE_GEN_TEST_PROMPT,
  IMAGE_GEN_ASPECT_RATIOS,
  describeImageGenError,
  fetchImageGenModels,
  isImageGenConfigured,
  loadImageGenConfig,
  saveImageGenConfig,
  testImageGenGeneration,
} from '../../utils/imageGenService';
import { LOVE_NEST_COLORS, LOVE_NEST_STYLES } from './loveNestTheme';

interface Props {
  open: boolean;
  onClose: () => void;
  onSaved?: (config: ImageGenConfig) => void;
}

const PROVIDER_DEFAULTS: Record<ImageGenProvider, { baseUrl: string; model: string }> = {
  gemini: { baseUrl: DEFAULT_IMAGE_GEN_CONFIG.baseUrl, model: DEFAULT_IMAGE_GEN_CONFIG.model },
  'openai-chat': { baseUrl: 'https://openrouter.ai/api/v1', model: 'google/gemini-2.5-flash-image' },
};

const S = LOVE_NEST_STYLES;
const labelStyle: React.CSSProperties = { color: LOVE_NEST_COLORS.inkSoft, fontWeight: 700, fontSize: 11, marginBottom: 6, display: 'block' };
const inputStyle: React.CSSProperties = { ...S.inset, color: LOVE_NEST_COLORS.ink, borderRadius: 14, width: '100%', padding: '10px 12px', fontSize: 12, outline: 'none' };
const hintStyle: React.CSSProperties = { color: LOVE_NEST_COLORS.inkFaint, fontSize: 10, lineHeight: '16px' };

/**
 * 爱巢 → 生图设置：配置接口、模型、全局正向/负向系统提示词，
 * 并支持拉取模型列表选择与「测试生图」验证（固定提示词「请生成一张卧室照」，测试图不入相册）。
 */
const ImageGenSettingsModal: React.FC<Props> = ({ open, onClose, onSaved }) => {
  const [config, setConfig] = useState<ImageGenConfig>(() => loadImageGenConfig());
  const [showKey, setShowKey] = useState(false);
  const [savedHint, setSavedHint] = useState('');
  const [models, setModels] = useState<string[]>([]);
  const [modelsLoading, setModelsLoading] = useState(false);
  const [modelsError, setModelsError] = useState('');
  const [modelFilter, setModelFilter] = useState('');
  const [testLoading, setTestLoading] = useState(false);
  const [testError, setTestError] = useState('');
  const [testPreview, setTestPreview] = useState<ImageGenResult | null>(null);

  useEffect(() => {
    if (open) {
      setConfig(loadImageGenConfig());
      setSavedHint('');
      setShowKey(false);
      setModels([]);
      setModelsLoading(false);
      setModelsError('');
      setModelFilter('');
      setTestLoading(false);
      setTestError('');
      setTestPreview(null);
    }
  }, [open]);

  const filteredModels = useMemo(() => {
    const keyword = modelFilter.trim().toLowerCase();
    return keyword ? models.filter(m => m.toLowerCase().includes(keyword)) : models;
  }, [models, modelFilter]);

  if (!open) return null;

  const patch = (updates: Partial<ImageGenConfig>) => setConfig(prev => ({ ...prev, ...updates }));
  const patchConnection = (updates: Partial<ImageGenConfig>) => {
    setConfig(prev => ({ ...prev, ...updates }));
    setSavedHint('');
    setTestError('');
    setTestPreview(null);
  };
  const changeProvider = (provider: ImageGenProvider) => {
    setConfig(prev => {
      if (prev.provider === provider) return prev;
      const defaults = PROVIDER_DEFAULTS[provider];
      return { ...prev, provider, baseUrl: defaults.baseUrl, model: defaults.model };
    });
    setModels([]);
    setModelsError('');
    setModelFilter('');
    setTestError('');
    setTestPreview(null);
  };
  const handleSave = () => {
    saveImageGenConfig(config);
    const normalized = loadImageGenConfig();
    setConfig(normalized);
    setSavedHint(isImageGenConfigured(normalized) ? '已保存，可以开始生图了。' : '已保存配置，但还需要填 API Key 才能生图。');
    onSaved?.(normalized);
  };

  const handleFetchModels = async () => {
    if (modelsLoading) return;
    setModelsLoading(true);
    setModelsError('');
    try {
      const list = await fetchImageGenModels(config);
      setModels(list);
      if (!list.length) setModelsError('接口返回了空的模型列表，可以手动填写模型名。');
    } catch (error) {
      setModels([]);
      setModelsError(describeImageGenError(error));
    } finally {
      setModelsLoading(false);
    }
  };

  const handleTest = async () => {
    if (testLoading) return;
    if (!isImageGenConfigured(config)) {
      setTestError('请先填写接口地址、模型名和 API Key，再测试生图。');
      return;
    }
    setTestLoading(true);
    setTestError('');
    setTestPreview(null);
    try {
      // 测试结果只放到 state 里展示，不调用 storeGeneratedImage，也不写任何相册/聊天。
      const result = await testImageGenGeneration(config);
      setTestPreview(result);
    } catch (error) {
      setTestError(describeImageGenError(error));
    } finally {
      setTestLoading(false);
    }
  };

  const sectionButton = (disabled = false): React.CSSProperties => ({
    ...S.raisedButton,
    borderRadius: 14,
    padding: '7px 12px',
    fontSize: 11,
    fontWeight: 800,
    opacity: disabled ? 0.55 : 1,
    cursor: disabled ? 'default' : 'pointer',
    color: LOVE_NEST_COLORS.ink,
  });

  return (
    <div className="fixed inset-0 z-[300] flex items-end sm:items-center justify-center p-0 sm:p-4" style={{ background: LOVE_NEST_COLORS.overlay }} onClick={onClose}>
      <div
        className="w-full sm:max-w-lg max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl p-5"
        style={{ ...S.screen, boxShadow: '10px 10px 28px rgba(75,48,52,0.28), -2px -2px 12px rgba(255,253,248,0.45)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-1">
          <h2 className="text-lg font-black" style={{ color: LOVE_NEST_COLORS.ink }}>爱巢 · 生图设置</h2>
          <button type="button" onClick={onClose} className="w-8 h-8 rounded-full text-lg leading-none font-bold" style={{ ...S.raisedButton, color: LOVE_NEST_COLORS.inkSoft }}>×</button>
        </div>
        <p className="text-xs leading-5 mb-4" style={{ color: LOVE_NEST_COLORS.inkSoft }}>
          这里配置一次，所有生图入口共用。全局正向/负向提示词每次调用都会自动发送。生图接口和聊天接口分开配置，密钥只保存在本机浏览器。
        </p>

        <label style={labelStyle}>接口类型</label>
        <select value={config.provider} onChange={(e) => changeProvider(e.target.value as ImageGenProvider)} style={{ ...inputStyle, marginBottom: 12 }}>
          <option value="gemini">Google Gemini 原生接口（支持参考图锁脸）</option>
          <option value="openai-chat">OpenAI 兼容 / OpenRouter 多模态接口（支持参考图）</option>
        </select>

        <label style={labelStyle}>接口地址 Base URL</label>
        <input
          value={config.baseUrl}
          onChange={(e) => { patchConnection({ baseUrl: e.target.value }); setModels([]); setModelsError(''); }}
          placeholder={PROVIDER_DEFAULTS[config.provider].baseUrl}
          style={{ ...inputStyle, marginBottom: 12, fontFamily: 'ui-monospace, monospace' }}
        />

        <div className="flex items-center justify-between" style={{ marginBottom: 6 }}>
          <label style={{ ...labelStyle, marginBottom: 0 }}>生图模型名</label>
          <button type="button" onClick={handleFetchModels} disabled={modelsLoading} style={sectionButton(modelsLoading)}>
            {modelsLoading ? '拉取中…' : '拉取模型列表'}
          </button>
        </div>
        <input
          value={config.model}
          onChange={(e) => { patch({ model: e.target.value }); setTestPreview(null); setTestError(''); setSavedHint(''); }}
          placeholder={PROVIDER_DEFAULTS[config.provider].model}
          style={{ ...inputStyle, marginBottom: 8, fontFamily: 'ui-monospace, monospace' }}
        />

        {models.length > 0 && (
          <div className="rounded-2xl p-3 mb-3" style={{ ...S.inset }}>
            <div className="text-[10px] mb-2" style={{ color: LOVE_NEST_COLORS.inkSoft }}>已拉取 {models.length} 个模型，点下方选择即可（带 image 的排在前面）</div>
            {models.length > 12 && (
              <input
                value={modelFilter}
                onChange={(e) => setModelFilter(e.target.value)}
                placeholder="筛选模型名…"
                className="w-full mb-2"
                style={{ ...S.insetSmall, ...inputStyle, padding: '7px 10px', fontSize: 11 }}
              />
            )}
            <select
              value={models.includes(config.model) ? config.model : ''}
              onChange={(e) => { if (e.target.value) { patch({ model: e.target.value }); setTestPreview(null); setTestError(''); setSavedHint(''); } }}
              style={{ ...inputStyle, fontFamily: 'ui-monospace, monospace' }}
            >
              <option value="">从 {models.length} 个模型中选择…</option>
              {filteredModels.map(m => <option key={m} value={m}>{m}</option>)}
            </select>
            {filteredModels.length === 0 && <div className="text-[10px] mt-2" style={{ color: LOVE_NEST_COLORS.inkFaint }}>没有匹配的模型，换个关键词试试。</div>}
          </div>
        )}
        {modelsError && (
          <div className="rounded-2xl px-3 py-2 mb-3 text-[11px] leading-5 break-words" style={{ background: LOVE_NEST_COLORS.accent, color: LOVE_NEST_COLORS.danger }}>
            {modelsError}
          </div>
        )}
        <p style={{ ...hintStyle, marginBottom: 12 }}>
          {config.provider === 'gemini'
            ? 'Gemini 原生：默认地址 https://generativelanguage.googleapis.com。请使用支持图像输出的模型（如 gemini-2.5-flash-image）；参考图会作为 inlineData 自动随请求上传。'
            : 'OpenAI 兼容：填到 /v1（例如 https://openrouter.ai/api/v1）或完整的 /chat/completions 地址。模型需支持多模态图像输出（如 OpenRouter 的 google/gemini-2.5-flash-image）。参考图走 image_url 自动上传。'}
        </p>

        <label style={labelStyle}>API Key</label>
        <div className="flex gap-2 mb-3">
          <input
            type={showKey ? 'text' : 'password'}
            value={config.apiKey}
            onChange={(e) => { patchConnection({ apiKey: e.target.value }); setModels([]); setModelsError(''); }}
            placeholder="粘贴生图 API Key"
            autoComplete="off"
            style={{ ...inputStyle, minWidth: 0, flex: 1, fontFamily: 'ui-monospace, monospace' }}
          />
          <button type="button" onClick={() => setShowKey(v => !v)} className="px-3 text-xs font-bold" style={{ ...S.raisedButton, borderRadius: 14, color: LOVE_NEST_COLORS.inkSoft }}>
            {showKey ? '隐藏' : '显示'}
          </button>
        </div>

        <label style={labelStyle}>默认画面比例</label>
        <select value={config.aspectRatio} onChange={(e) => { patch({ aspectRatio: e.target.value }); setTestPreview(null); }} style={{ ...inputStyle, marginBottom: 14 }}>
          {IMAGE_GEN_ASPECT_RATIOS.map(r => <option key={r} value={r}>{r}</option>)}
        </select>

        <label style={labelStyle}>全局正向系统提示词</label>
        <textarea
          value={config.positivePrompt}
          onChange={(e) => patch({ positivePrompt: e.target.value })}
          rows={3}
          placeholder="例：高质量，自然光影，真实摄影质感，细节清晰，构图讲究"
          style={{ ...inputStyle, marginBottom: 4, resize: 'vertical', lineHeight: '20px' }}
        />
        <p style={{ ...hintStyle, marginBottom: 10 }}>每次生图都会自动附在最前面，用来固定你喜欢的画风/质量。</p>

        <label style={labelStyle}>全局负向系统提示词</label>
        <textarea
          value={config.negativePrompt}
          onChange={(e) => patch({ negativePrompt: e.target.value })}
          rows={3}
          placeholder="例：低清晰度，模糊，畸形的手，多余的手指，文字，水印"
          style={{ ...inputStyle, marginBottom: 4, resize: 'vertical', lineHeight: '20px' }}
        />
        <p style={{ ...hintStyle, marginBottom: 14 }}>
          每次生图都会自动作为「必须避免」追加。Gemini 没有独立的 negative_prompt 参数，这里会以文字指令方式传给模型（效果取决于模型）；OpenAI 兼容接口同理。
        </p>

        {/* 测试生图：只显示预览，不入相册/不写聊天 */}
        <div className="rounded-2xl p-3 mb-4" style={{ ...S.inset }}>
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-xs font-black" style={{ color: LOVE_NEST_COLORS.ink }}>测试生图</div>
              <div className="text-[10px] mt-0.5 leading-4" style={{ color: LOVE_NEST_COLORS.inkSoft }}>
                默认发送「{DEFAULT_IMAGE_GEN_TEST_PROMPT}」，成功返回图片即说明模型可用；测试图不会保存。
              </div>
            </div>
            <button type="button" onClick={handleTest} disabled={testLoading} style={{ ...sectionButton(testLoading), flexShrink: 0 }}>
              {testLoading ? '测试中…' : '测试生图'}
            </button>
          </div>
          {testLoading && (
            <div className="mt-3 text-[11px] animate-pulse" style={{ color: LOVE_NEST_COLORS.inkSoft }}>
              正在请求模型生成卧室照…（可能需要十几秒）
            </div>
          )}
          {testError && (
            <div className="mt-3 rounded-xl px-3 py-2 text-[11px] leading-5 break-words" style={{ background: LOVE_NEST_COLORS.accent, color: LOVE_NEST_COLORS.danger }}>
              测试失败：{testError}
            </div>
          )}
          {testPreview && (
            <div className="mt-3">
              <img src={testPreview.dataUrl} alt="测试生图预览（未保存）" className="w-full max-h-64 object-contain rounded-2xl" style={{ background: LOVE_NEST_COLORS.bgAlt }} />
              <div className="mt-2 text-[11px] font-bold" style={{ color: LOVE_NEST_COLORS.success }}>✓ 连接成功，模型返回了图片（测试图未保存到爱巢或聊天）</div>
              <details className="mt-1 text-[10px]" style={{ color: LOVE_NEST_COLORS.inkFaint }}>
                <summary className="cursor-pointer">查看测试实际发送的提示词</summary>
                <pre className="mt-1 whitespace-pre-wrap break-words leading-4 font-sans">{testPreview.finalPrompt}</pre>
              </details>
            </div>
          )}
        </div>

        {savedHint && (
          <div className="mb-3 rounded-2xl px-3 py-2 text-xs" style={{ background: LOVE_NEST_COLORS.bgAlt, color: LOVE_NEST_COLORS.ink }}>{savedHint}</div>
        )}

        <div className="flex gap-2">
          <button type="button" onClick={handleSave} className="flex-1 rounded-2xl py-3 text-sm font-black active:scale-[.98]" style={S.accentButton}>
            保存设置
          </button>
          <button type="button" onClick={onClose} className="px-5 rounded-2xl py-3 text-sm font-bold" style={S.raisedButton}>
            关闭
          </button>
        </div>
      </div>
    </div>
  );
};

export default ImageGenSettingsModal;
