import React, { useRef, useState } from 'react';
import TokenImg from '../os/TokenImg';
import { processImageToBlob } from '../../utils/file';
import { putImageBlobDeduped } from '../../utils/blobRef';

interface FaceRefUploaderProps {
  value?: string;
  onChange: (value: string | undefined) => void;
  title?: string;
  hint?: string;
}

/**
 * 生图锁脸参考照上传（角色档案 / 我的档案共用）。
 * 与普通头像分开保存：走独立的 faceRefImage 字段，保留清晰正面照，供生图接口作为参考图。
 */
const FaceRefUploader: React.FC<FaceRefUploaderProps> = ({ value, onChange, title = '生图锁脸参考照', hint }) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setBusy(true);
    try {
      if (!file.type.startsWith('image/')) throw new Error('请上传图片文件');
      // 锁脸图用比聊天图更高的分辨率与质量，避免把五官压糊。
      const blob = await processImageToBlob(file, { maxWidth: 1536, quality: 0.92, forceJpeg: true });
      const { token } = await putImageBlobDeduped(blob);
      onChange(token);
    } catch (err: any) {
      setError(err?.message || '照片处理失败');
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-100 p-4 shadow-sm">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="relative w-20 h-20 shrink-0 rounded-2xl overflow-hidden border-2 border-dashed border-slate-200 bg-slate-50 flex items-center justify-center active:scale-95 transition-transform"
          title="点击上传清晰正脸照"
        >
          {value ? (
            <TokenImg value={value} alt={title} className="w-full h-full object-cover" />
          ) : (
            <span className="text-[10px] text-slate-400 text-center leading-4 px-1">上传<br />清晰正脸照</span>
          )}
          {busy && <span className="absolute inset-0 bg-white/70 flex items-center justify-center text-[10px] text-slate-500">处理中…</span>}
        </button>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-bold text-slate-700">{title}</div>
          <p className="mt-1 text-[11px] leading-4 text-slate-400">
            {hint || '请上传一张光线充足、五官清晰的正面照片。生成合照时会把角色和你的照片自动作为参考图上传，严格锁脸。此照片只用于 AI 生图，不影响聊天头像。'}
          </p>
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              disabled={busy}
              className="px-3 py-1.5 rounded-full bg-slate-800 text-white text-[11px] font-bold active:scale-95 disabled:opacity-50"
            >
              {value ? '更换照片' : '上传照片'}
            </button>
            {value && (
              <button
                type="button"
                onClick={() => onChange(undefined)}
                disabled={busy}
                className="px-3 py-1.5 rounded-full bg-rose-50 text-rose-500 text-[11px] font-bold active:scale-95 disabled:opacity-50"
              >
                移除
              </button>
            )}
          </div>
        </div>
      </div>
      {error && <p className="mt-2 text-[11px] text-rose-500">{error}</p>}
      <input ref={inputRef} type="file" accept="image/*" className="hidden" onChange={handleFile} />
    </div>
  );
};

export default FaceRefUploader;
