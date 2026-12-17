/**
 * 角色主动生图的聊天侧执行器。
 * useChatAI 在正常后处理之前解析 [[GEN_IMAGE: ...]] 标签；正文照常落库后调用这里：
 * 1) 根据 mode 自动从角色/用户档案取锁脸参考图
 * 2) 调生图接口，把结果存成 blobref
 * 3) 以 role=assistant, type=image 的消息写进当前聊天，并附带进系统「相册」
 */
import type { CharacterProfile, Message, UserProfile } from '../types';
import { DB } from './db';
import {
  describeImageGenError,
  generateImage,
  resolveImageReferences,
  storeGeneratedImage,
  type ImageGenTagRequest,
} from './imageGenService';

function localDateKey(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export async function processChatImageRequests(params: {
  char: CharacterProfile;
  user: UserProfile;
  requests: ImageGenTagRequest[];
  addToast: (message: string, type: 'success' | 'error' | 'info') => void;
  setSearchStatus?: (text: string) => void;
  signal?: AbortSignal;
}): Promise<number> {
  const { char, user, requests, addToast, setSearchStatus, signal } = params;
  let count = 0;
  for (const req of requests) {
    if (signal?.aborted) break;
    if (!req.prompt) continue;
    setSearchStatus?.('正在按 TA 的描述生成图片…');
    try {
      const references = resolveImageReferences(req.mode, char, user);
      const result = await generateImage({ prompt: req.prompt, references, signal });
      const token = await storeGeneratedImage(result.dataUrl);
      const ts = Date.now();
      const savedId = await DB.saveMessage({
        charId: char.id,
        role: 'assistant',
        type: 'image',
        content: token,
        timestamp: ts,
        metadata: {
          imageGen: {
            prompt: req.prompt,
            mode: req.mode,
            referenceLabels: references.map(r => r.label),
            finalPrompt: result.finalPrompt,
          },
        },
      } as Omit<Message, 'id'>);
      count++;
      // 聊天图片同时进系统相册（与用户手动发图的既有行为一致）；失败不影响消息本身。
      try {
        await DB.saveGalleryImage({
          id: `img-${ts}-${Math.random()}`,
          charId: char.id,
          url: token,
          timestamp: ts,
          sourceMessageId: savedId,
          savedDate: localDateKey(ts),
        });
      } catch (galleryError) {
        console.warn('[imageGenChat] 生图已发送，但写入系统相册失败', galleryError);
      }
    } catch (error) {
      console.warn('[imageGenChat] 角色主动生图失败', error);
      addToast(`生图失败：${describeImageGenError(error)}`, 'error');
    }
  }
  setSearchStatus?.('');
  return count;
}
