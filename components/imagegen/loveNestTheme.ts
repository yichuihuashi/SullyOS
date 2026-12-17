import type { CSSProperties } from 'react';

/**
 * 爱巢 ·「奶油玫瑰」低饱和粉色新拟态主题
 *
 * 配色思路：用奶油白做大面积呼吸底色，低饱和藕粉/豆沙粉做层次，
 * 深可可玫瑰棕做文字；避免高饱和亮粉和纯白大面积堆叠，保留柔和的粉调。
 */
export const LOVE_NEST_COLORS = {
  /** 奶油白暖底：主背景与浮雕卡片的受光面 */
  bg: '#FAF8F7',
  /** 藕粉：次级卡片、输入框底色、渐变起点 */
  bgAlt: '#fff5f9',
  /** 蓝：强调按钮、粉色渐变终点 */
  accent: '#e1f6ff',
  /** 深豆沙玫瑰：图标、标题、收藏爱心等小面积重点色 */
  accentStrong: '#b15161',
  /** 主文字：暖调深可可玫瑰棕，不用纯黑，画面更柔 */
  ink: '#623e46',
  /** 次级文字 */
  inkSoft: '#836168',
  /** 弱提示文字 */
  inkFaint: '#a89a9b',
  /** 浅色高光（比纯白更贴暖背景） */
  highlight: '#FFFDF8',
  /** 花体标题色 */
  title: '#A66572',
  /** 强调按钮上的文字 */
  accentText: '#5a4549',
  /** 状态色：全部降饱和，避免跳出粉色系 */
  success: '#5F806B',
  warning: '#bdaf7d',
  danger: '#6d0010',
  /** 弹窗遮罩 */
  overlay: 'rgba(75, 38, 43, 0.4)',
  overlayStrong: 'rgba(75, 48, 52, 0.56)',
} as const;

/** Windows / macOS 常见手写花体字回退链 */
export const LOVE_NEST_SCRIPT_FONT = "'Segoe Script', 'Brush Script MT', 'Lucida Handwriting', 'Snell Roundhand', 'Apple Chancery', cursive";

// 暖色新拟态阴影：暗部带一点豆沙粉，亮部用奶油白，不用冷灰/纯黑。
const DARK_SHADOW = 'rgba(168, 116, 121, 0.30)';
const DARK_SHADOW_SOFT = 'rgba(168, 116, 121, 0.24)';
const LIGHT_SHADOW = 'rgba(255, 253, 248, 0.94)';
const INSET_DARK = 'rgba(158, 108, 113, 0.25)';
const INSET_LIGHT = 'rgba(255, 253, 248, 0.88)';

export const LOVE_NEST_STYLES: Record<string, CSSProperties> = {
  screen: {
    background: LOVE_NEST_COLORS.bg,
    color: LOVE_NEST_COLORS.ink,
  },
  surface: {
    background: LOVE_NEST_COLORS.bg,
    boxShadow: `8px 8px 18px ${DARK_SHADOW}, -7px -7px 16px ${LIGHT_SHADOW}`,
    border: 'none',
  },
  surfaceAlt: {
    background: LOVE_NEST_COLORS.bgAlt,
    boxShadow: `7px 7px 16px ${DARK_SHADOW_SOFT}, -7px -7px 16px ${LIGHT_SHADOW}`,
    border: 'none',
  },
  surfaceSoft: {
    background: LOVE_NEST_COLORS.bg,
    boxShadow: `4px 4px 10px ${DARK_SHADOW_SOFT}, -4px -4px 10px ${LIGHT_SHADOW}`,
    border: 'none',
  },
  inset: {
    background: LOVE_NEST_COLORS.bgAlt,
    boxShadow: `inset 4px 4px 9px ${INSET_DARK}, inset -4px -4px 9px ${INSET_LIGHT}`,
    border: 'none',
  },
  insetSmall: {
    background: LOVE_NEST_COLORS.bgAlt,
    boxShadow: `inset 2px 2px 5px ${INSET_DARK}, inset -2px -2px 5px ${INSET_LIGHT}`,
    border: 'none',
  },
  raisedButton: {
    background: LOVE_NEST_COLORS.bg,
    boxShadow: `4px 4px 9px ${DARK_SHADOW}, -4px -4px 9px ${LIGHT_SHADOW}`,
    border: 'none',
    color: LOVE_NEST_COLORS.ink,
  },
  accentButton: {
    background: `linear-gradient(145deg, ${LOVE_NEST_COLORS.bgAlt}, ${LOVE_NEST_COLORS.accent})`,
    boxShadow: `5px 5px 12px rgba(164, 109, 115, 0.32), -4px -4px 10px ${LIGHT_SHADOW}`,
    border: 'none',
    color: LOVE_NEST_COLORS.accentText,
  },
  pressed: {
    background: LOVE_NEST_COLORS.bgAlt,
    boxShadow: `inset 4px 4px 9px ${INSET_DARK}, inset -4px -4px 9px ${INSET_LIGHT}`,
    border: 'none',
  },
};
