import { getLocales } from 'expo-localization';
import { createInstance } from 'i18next';
import { initReactI18next } from 'react-i18next';

import de from './locales/de.json';
import en from './locales/en.json';
import es from './locales/es.json';
import fr from './locales/fr.json';
import ja from './locales/ja.json';
import ko from './locales/ko.json';
import zhHans from './locales/zh-Hans.json';
import zhHant from './locales/zh-Hant.json';
import { resolveLanguage, type LanguageCode, type LanguageSetting } from './resolve';

export { LANGUAGE_CODES, isLanguageCode, isLanguageSetting, resolveLanguage } from './resolve';
export type { LanguageCode, LanguageSetting, LocaleLike } from './resolve';
export { LANGUAGE_ENDONYMS } from './endonyms';
export { renderLocalized, renderSection } from './render';
export type { TranslationKey } from './keys';

export const resources = {
  en: { translation: en },
  'zh-Hans': { translation: zhHans },
  'zh-Hant': { translation: zhHant },
  ja: { translation: ja },
  ko: { translation: ko },
  es: { translation: es },
  fr: { translation: fr },
  de: { translation: de },
};

/**
 * One dedicated instance: `initReactI18next` registers it as react-i18next's default, and because the
 * resources are bundled it initializes synchronously (`initAsync: false`) — the first render already
 * has translated strings, with no Suspense boundary or empty flash.
 */
const instance = createInstance();

void instance.use(initReactI18next).init({
  resources,
  lng: resolveLanguage(getLocales()),
  fallbackLng: 'en',
  supportedLngs: Object.keys(resources),
  initAsync: false,
  returnNull: false,
  interpolation: { escapeValue: false },
});

/** Applies a persisted setting: `'system'` re-resolves the device locale list. */
export function applyLanguageSetting(setting: LanguageSetting): LanguageCode {
  const next = setting === 'system' ? resolveLanguage(getLocales()) : setting;
  if (instance.language !== next) void instance.changeLanguage(next);
  return next;
}

/** BCP 47 tag to hand to `Intl` formatters for the active language. */
export function activeLocale(): string {
  return instance.language || 'en';
}

export { instance as i18n };
