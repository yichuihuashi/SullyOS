/**
 * 爱巢相册的持久化：存进已有 assets 表（key = love_nest_photos_v1），
 * 相册条目里的 url 是 blobref 令牌；assets 表本来就在 blobGc 的 REF_SOURCE_STORES 清单里，
 * 因此不需要改 IndexedDB schema / DB_VERSION，也不会被孤儿图片 GC 误删。
 */
import { DB } from './db';

export const LOVE_NEST_ASSET_KEY = 'love_nest_photos_v1';
export const LOVE_NEST_MAX_PHOTOS = 200;

export type LoveNestPhotoSource = 'manual' | 'char_photo' | 'imported';

export interface LoveNestPhoto {
  id: string;
  /** 这张照片归属的角色 */
  charId: string;
  /** blobref 令牌（或旧数据的 data URL） */
  url: string;
  /** 实际使用的画面提示词（不含全局系统提示词） */
  prompt: string;
  /** 角色自己想说的话，或手动备注 */
  caption?: string;
  /** 本地图库导入时的原始文件名（仅 imported 来源） */
  originalName?: string;
  createdAt: number;
  source: LoveNestPhotoSource;
  /** 收藏：在爱巢相册与「My Love」展示界面里收藏的照片都会排在未收藏之前。 */
  favorite?: boolean;
  /** 是否指定展示在首页「坠入爱巢」入口上方的横向手风琴画廊。都没指定时默认取最近四张。 */
  showcase?: boolean;
  /** 仅记录参考图标签，便于以后查看是否锁脸；不存图片副本 */
  referenceLabels?: string[];
}

function sanitizePhoto(raw: any): LoveNestPhoto | null {
  if (!raw || typeof raw !== 'object') return null;
  if (typeof raw.url !== 'string' || !raw.url) return null;
  if (typeof raw.charId !== 'string' || !raw.charId) return null;
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : `ln-${raw.createdAt || Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    charId: raw.charId,
    url: raw.url,
    prompt: typeof raw.prompt === 'string' ? raw.prompt : '',
    caption: typeof raw.caption === 'string' ? raw.caption : undefined,
    createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : Date.now(),
    source: raw.source === 'char_photo' ? 'char_photo' : raw.source === 'imported' ? 'imported' : 'manual',
    originalName: typeof raw.originalName === 'string' ? raw.originalName : undefined,
    favorite: raw.favorite === true ? true : undefined,
    showcase: raw.showcase === true ? true : undefined,
    referenceLabels: Array.isArray(raw.referenceLabels) ? raw.referenceLabels.filter((x: unknown): x is string => typeof x === 'string') : undefined,
  };
}

/** 展示顺序：收藏优先，其次按生成时间倒序（新的在前）。 */
export function sortLoveNestPhotosForDisplay(photos: LoveNestPhoto[]): LoveNestPhoto[] {
  return [...photos].sort((a, b) => Number(!!b.favorite) - Number(!!a.favorite) || b.createdAt - a.createdAt);
}

/** 首页手风琴的展示照片：人工指定的排在前面；不足四张时用近期照片补齐到四张（总数不足则全部展示）。 */
export function pickLoveNestShowcasePhotos(photos: LoveNestPhoto[]): LoveNestPhoto[] {
  const byNewest = [...photos].sort((a, b) => b.createdAt - a.createdAt);
  const picked = byNewest.filter(p => p.showcase);
  if (!picked.length) return byNewest.slice(0, 4);
  const pickedIds = new Set(picked.map(p => p.id));
  return [...picked, ...byNewest.filter(p => !pickedIds.has(p.id))].slice(0, 4);
}

export async function loadLoveNestPhotos(): Promise<LoveNestPhoto[]> {
  try {
    const raw = await DB.getAsset(LOVE_NEST_ASSET_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map(sanitizePhoto).filter((p: LoveNestPhoto | null): p is LoveNestPhoto => !!p)
      .sort((a: LoveNestPhoto, b: LoveNestPhoto) => b.createdAt - a.createdAt);
  } catch (error) {
    console.warn('[LoveNest] 读取爱巢相册失败', error);
    return [];
  }
}

export async function saveLoveNestPhotos(photos: LoveNestPhoto[]): Promise<void> {
  const clipped = photos.slice(0, LOVE_NEST_MAX_PHOTOS);
  await DB.saveAsset(LOVE_NEST_ASSET_KEY, JSON.stringify(clipped));
}

export function makeLoveNestPhotoId(): string {
  return `ln-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}
