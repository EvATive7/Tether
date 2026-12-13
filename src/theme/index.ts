import { Platform, useColorScheme } from 'react-native';

import { useApp } from '@/store/app';

/**
 * Use warm neutrals and generous whitespace.
 * Assistant replies span the full width. User messages sit in light rounded bubbles on the right.
 */
const light = {
  bg: '#FAF9F6',
  surface: '#FFFFFF',
  elevated: '#F1EFEA',
  pressed: '#E9E6DF',
  border: '#E4E1DA',
  borderStrong: '#D3CFC6',
  text: '#1D1C1A',
  textSecondary: '#6B675F',
  textTertiary: '#9E998F',
  ink: '#1D1C1A',
  onInk: '#FAF9F6',
  accent: '#2F7A68',
  accentSoft: '#E3F0EC',
  selection: 'rgba(47,122,104,0.28)',
  /** Use a stronger selection color for darker code blocks. */
  codeSelection: 'rgba(47,122,104,0.42)',
  warn: '#B4632B',
  warnSoft: '#F7E9DD',
  danger: '#B3412F',
  success: '#2F7A68',
  codeBg: '#F1EFEA',
  scrim: 'rgba(20,19,17,0.32)',
  sheetScrim: 'rgba(20,19,17,0.38)',
  bubble: '#EFECE6',
  online: '#3A9A6A',
  offline: '#B8B3A9',
  /** Addition and deletion backgrounds for edit diffs. */
  diffAdd: '#E6F2EA',
  diffDel: '#FBEAE6',
};

export type Palette = typeof light;

const dark: Palette = {
  bg: '#1B1A18',
  surface: '#242320',
  elevated: '#2C2B28',
  pressed: '#36342F',
  border: '#34322E',
  borderStrong: '#46433D',
  text: '#ECE9E2',
  textSecondary: '#A9A59C',
  textTertiary: '#77736B',
  ink: '#ECE9E2',
  onInk: '#1B1A18',
  accent: '#6CC2AA',
  accentSoft: '#22332E',
  selection: 'rgba(108,194,170,0.32)',
  codeSelection: 'rgba(108,194,170,0.46)',
  warn: '#E29A62',
  warnSoft: '#3A2C21',
  danger: '#E07A66',
  success: '#6CC2AA',
  codeBg: '#242320',
  scrim: 'rgba(0,0,0,0.5)',
  sheetScrim: 'rgba(0,0,0,0.55)',
  bubble: '#2E2D29',
  online: '#5BC08A',
  offline: '#5E5B55',
  diffAdd: '#22322A',
  diffDel: '#38251F',
};

export const palettes = { light, dark };

export function useTheme() {
  const system = useColorScheme();
  const mode = useApp((s) => s.settings.theme);
  const scheme = mode === 'system' ? (system === 'dark' ? 'dark' : 'light') : mode;
  return { c: scheme === 'dark' ? dark : light, scheme } as const;
}

/** Use the system font (MiSans on Xiaomi) and set only fontWeight for bold text. */
export const font = {
  mono: Platform.select({ ios: 'Menlo', default: 'monospace' }),
};

/** Prioritize readability with 16/27 body type and line height. */
export const type = {
  body: { fontSize: 16, lineHeight: 27 },
  bodySmall: { fontSize: 14.5, lineHeight: 22 },
  caption: { fontSize: 13, lineHeight: 18 },
  micro: { fontSize: 11.5, lineHeight: 15 },
  title: { fontSize: 17, lineHeight: 22 },
  h1: { fontSize: 22, lineHeight: 30 },
  h2: { fontSize: 19, lineHeight: 27 },
  h3: { fontSize: 17, lineHeight: 25 },
  greeting: { fontSize: 30, lineHeight: 38 },
  code: { fontSize: 13.5, lineHeight: 20 },
} as const;

export const radius = { sm: 8, md: 12, lg: 16, xl: 22, pill: 999 } as const;

export const spring = {
  snappy: { damping: 34, stiffness: 360, mass: 0.9, overshootClamping: true },
  gentle: { damping: 30, stiffness: 260, mass: 1, overshootClamping: true },
  sheet: { damping: 36, stiffness: 340, mass: 0.9, overshootClamping: true },
} as const;
