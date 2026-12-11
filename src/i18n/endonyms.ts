import type { LanguageCode } from './resolve';

/**
 * Language names are always shown as endonyms so the list stays readable no matter which language
 * the app is currently in. They are intentionally not translated.
 */
export const LANGUAGE_ENDONYMS: Record<LanguageCode, string> = {
  en: 'English',
  'zh-Hans': '简体中文',
  'zh-Hant': '繁體中文',
  ja: '日本語',
  ko: '한국어',
  es: 'Español',
  fr: 'Français',
  de: 'Deutsch',
};
