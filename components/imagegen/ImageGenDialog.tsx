import React, { useEffect, useState } from 'react';
import type { CharacterProfile, UserProfile } from '../../types';
import TokenImg from '../os/TokenImg';
import {
  describeImageGenError,
  generateImage,
  isImageGenConfigured,
  loadImageGenConfig,
  storeGeneratedImage,
  type ImageGenConfig,
  type ImageGenReference,
  type ImageGenResult,
} from '../../utils/imageGenService';
import { LOVE_NEST_COLORS, LOVE_NEST_STYLES } from './loveNestTheme';

export interface ImageGenDialogPayload {
  token: string;
  dataUrl: string;
  prompt: string;
  references: ImageGenReference[];
  result: ImageGenResult;
}

interface Props {
  open: boolean;
  onClose: () => void;
  char?: CharacterProfile | null;
  user?: UserProfile | null;
  title?: string;
  confirmLabel?: string;
  onConfirm: (payload: ImageGenDialogPayload) => Promise<void> | void;
  onOpenSettings?: () => void;
  initialPrompt?: string;
}

const S = LOVE_NEST_STYLES;
const C = LOVE_NEST_COLORS;
const inputStyle: React.CSSProperties = { ...S.inset, color: C.ink, borderRadius: 16, width: '100%', padding: '10px 12px', fontSize: 13, outline: 'none' };

/**
 * 通用生图对话框（聊天框生图按钮 + 爱巢手动生图共用）。
 * 勾选角色/用户的锁脸参考照后调用生图，拿到预览确认后再发送或保存。
 * 视觉：低饱和粉色新拟态。
 */
const ImageGenDialog: React.FC<Props> = ({
  open, onClose, char, user, title = 'AI 生图',
  confirmLabel = '发送到聊天', onConfirm, onOpenSettings, initialPrompt = '',
}) => {
  const [prompt, setPrompt] = useState(initialPrompt);
  const [useCharRef, setUseCharRef] = useState(true);
  const [useUserRef, setUseUserRef] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<ImageGenDialogPayload | null>(null);
  const [config, setConfig] = useState<ImageGenConfig>(() => loadImageGenConfig());

  useEffect(() => {
    if (!open) return;
    setPrompt(initialPrompt);
    setUseCharRef(!!char?.faceRefImage);
    setUseUserRef(!!char?.faceRefImage && !!user?.faceRefImage);
    setPreview(null);
    setError('');
    setGenerating(false);
    setConfirming(false);
    setConfig(loadImageGenConfig());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, char?.id, char?.faceRefImage, user?.faceRefImage]);

  if (!open) return null;

  const configured = isImageGenConfigured(config);
  const hasCharRef = !!char?.faceRefImage;
  const hasUserRef = !!user?.faceRefImage;

  const buildRefs = (): ImageGenReference[] => {
    const refs: ImageGenReference[] = [];
    if (useCharRef && hasCharRef && char?.faceRefImage) {
      refs.push({ label: `${char.name || '角色'}（角色本人）`, role: 'character', image: char.faceRefImage });
    }
    if (useUserRef && hasUserRef && user?.faceRefImage) {
      refs.push({ label: `${user.name || '我'}（用户本人）`, role: 'user', image: user.faceRefImage });
    }
    return refs;
  };

  const handleGenerate = async () => {
    if (!prompt.trim()) { setError('请先输入你想画的内容'); return; }
    if (!configured) { setError('还没有配置生图接口，请先点开「生图设置」填写。'); return; }
    setGenerating(true);
    setError('');
    setPreview(null);
    try {
      const refs = buildRefs();
      const result = await generateImage({ prompt: prompt.trim(), references: refs });
      const token = await storeGeneratedImage(result.dataUrl);
      setPreview({ token, dataUrl: result.dataUrl, prompt: prompt.trim(), references: refs, result });
    } catch (err) {
      setError(describeImageGenError(err));
    } finally {
      setGenerating(false);
    }
  };

  const handleConfirm = async () => {
    if (!preview) return;
    setConfirming(true);
    setError('');
    try {
      await onConfirm(preview);
      setPreview(null);
      onClose();
    } catch (err) {
      setError(describeImageGenError(err));
    } finally {
      setConfirming(false);
    }
  };

  const refRow = (enabled: boolean, has: boolean, onChange: (v: boolean) => void, image: string, label: string, missingHint: string) => (
    <label className="flex items-center gap-2.5 rounded-2xl px-3 py-2" style={{ ...(has ? S.surfaceSoft : S.inset), opacity: has ? 1 : 0.68 }}>
      <input
        type="checkbox"
        checked={enabled && has}
        disabled={!has}
        onChange={(e) => { onChange(e.target.checked); setPreview(null); }}
        className="w-4 h-4"
        style={{ accentColor: C.accentStrong }}
      />
      {has
        ? <TokenImg value={image} className="w-10 h-10 rounded-xl object-cover shrink-0" alt={label} />
        : <span className="w-10 h-10 rounded-xl flex items-center justify-center text-sm shrink-0" style={{ ...S.inset, background: C.bgAlt }}>👤</span>}
      <span className="min-w-0 flex-1">
        <span className="block text-xs font-bold" style={{ color: C.ink }}>{label}</span>
        <span className="block text-[10px] leading-4" style={{ color: C.inkSoft }}>{has ? '自动作为参考图上传 · 严格锁脸' : missingHint}</span>
      </span>
    </label>
  );

  return (
    <div className="fixed inset-0 z-[300] flex items-end sm:items-center justify-center p-0 sm:p-4" style={{ background: C.overlay }} onClick={onClose}>
      <div
        className="w-full sm:max-w-md max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl p-5"
        style={{ ...S.screen, boxShadow: '10px 10px 28px rgba(75,48,52,0.28), -2px -2px 12px rgba(255,253,248,0.45)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-1">
          <h2 className="text-lg font-black" style={{ color: C.ink }}>{title}</h2>
          <button type="button" onClick={onClose} className="w-8 h-8 rounded-full text-lg font-bold leading-none" style={{ ...S.raisedButton, color: C.inkSoft }}>×</button>
        </div>
        <p className="text-[11px] leading-5 mb-3" style={{ color: C.inkSoft }}>
          输入画面描述，点击生成；确认预览后才会{confirmLabel.includes('保存') ? '保存到爱巢' : '发送到聊天'}。
          全局正向/负向系统提示词会自动附加。
        </p>

        {!configured && (
          <div className="mb-3 rounded-2xl p-3 text-xs leading-5" style={{ ...S.inset, color: C.inkSoft }}>
            还没有配置生图接口。
            {onOpenSettings && (
              <button type="button" onClick={() => onOpenSettings()} className="ml-2 font-bold underline">打开生图设置</button>
            )}
          </div>
        )}

        <label className="block text-xs font-bold mb-1.5" style={{ color: C.inkSoft }}>你想画什么？</label>
        <textarea
          value={prompt}
          onChange={(e) => { setPrompt(e.target.value); setPreview(null); }}
          rows={4}
          placeholder="例：傍晚的海边，两个人并肩看落日，暖色逆光，半身构图，真实摄影质感"
          className="resize-y leading-5"
          style={{ ...inputStyle, marginBottom: 4 }}
        />

        <div className="mt-3 space-y-2">
          {refRow(useCharRef, hasCharRef, setUseCharRef, char?.faceRefImage || '',
            `${char?.name || '角色'} · 锁脸参考图`,
            '角色档案里还没上传清晰正脸照')}
          {refRow(useUserRef, hasUserRef, setUseUserRef, user?.faceRefImage || '',
            `${user?.name || '我'} · 锁脸参考图`,
            '个人档案里还没上传清晰正脸照')}
        </div>
        <p className="text-[10px] leading-4 mt-1.5" style={{ color: C.inkFaint }}>
          两人同框时请把两张都勾上；只有一个人的照片请只勾对应那个人的参考照，避免把另一张脸混入。
        </p>

        <div className="mt-3 flex items-center justify-between gap-2 text-[10px]" style={{ color: C.inkSoft }}>
          <span className="truncate">当前接口：{config.provider === 'gemini' ? 'Gemini 原生' : 'OpenAI 兼容'} · {config.model || '未填模型'}</span>
          {onOpenSettings && (
            <button type="button" onClick={() => onOpenSettings()} className="shrink-0 px-3 py-1.5 rounded-full text-[10px] font-bold" style={{ ...S.raisedButton, padding: '6px 10px' }}>生图设置</button>
          )}
        </div>

        {error && (
          <div className="mt-3 rounded-2xl px-3 py-2 text-xs leading-5 break-words" style={{ background: C.accent, color: C.danger }}>
            {error}
          </div>
        )}

        {preview && (
          <div className="mt-4">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-xs font-bold" style={{ color: C.ink }}>生成预览</span>
              <span className="text-[10px] break-all truncate max-w-[70%]" style={{ color: C.inkSoft }}>已带 {preview.references.length} 张锁脸参考图</span>
            </div>
            <img src={preview.dataUrl} alt="生成预览" className="w-full max-h-72 object-contain rounded-2xl" style={{ background: C.bgAlt }} />
            <details className="mt-2 text-[10px]" style={{ color: C.inkFaint }}>
              <summary className="cursor-pointer">查看实际使用的提示词（含全局系统提示词）</summary>
              <pre className="mt-1 whitespace-pre-wrap break-words leading-4 font-sans">{preview.result.finalPrompt}</pre>
            </details>
          </div>
        )}

        <div className="mt-4 flex gap-2">
          <button
            type="button"
            onClick={handleGenerate}
            disabled={generating || confirming || !prompt.trim()}
            className="flex-1 rounded-2xl py-3 text-sm font-black active:scale-[.98] disabled:opacity-50"
            style={S.accentButton}
          >
            {generating ? '正在生图…' : preview ? '重新生成' : '生成图片'}
          </button>
          {preview && (
            <button
              type="button"
              onClick={handleConfirm}
              disabled={confirming || generating}
              className="flex-1 rounded-2xl py-3 text-sm font-black active:scale-[.98] disabled:opacity-50"
              style={S.raisedButton}
            >
              {confirming ? '处理中…' : confirmLabel}
            </button>
          )}
        </div>
        <p className="text-[10px] text-center mt-2.5" style={{ color: C.inkFaint }}>生成结果仅在确认后写入相册/聊天；未确认的预览不会保存。</p>
      </div>
    </div>
  );
};

export default ImageGenDialog;
