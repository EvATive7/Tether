/**
 * Pure language resolution for the supported locales. Kept free of Expo / React imports so it can be
 * unit-tested in a plain Node environment.
 */

export const LANGUAGE_CODES = ['en', 'zh-Hans', 'zh-Hant', 'ja', 'ko', 'es', 'fr', 'de'] as const;

export type LanguageCode = (typeof LANGUAGE_CODES)[number];

/** `'system'` follows the device locale; anything else pins the app language. */
export type LanguageSetting = 'system' | LanguageCode;

/** The subset of `expo-localization`'s `Locale` that language resolution needs. */
export type LocaleLike = {
  languageCode?: string | null;
  languageScriptCode?: string | null;
  regionCode?: string | null;
};

const DIRECT: Record<string, LanguageCode> = {
  en: 'en',
  ja: 'ja',
  ko: 'ko',
  es: 'es',
  fr: 'fr',
  de: 'de',
};

const TRADITIONAL_REGIONS = new Set(['TW', 'HK', 'MO']);

function resolveLocale(locale: LocaleLike): LanguageCode | null {
  const language = locale.languageCode?.trim().toLowerCase();
  if (!language) return null;
  if (language === 'zh') {
    const script = locale.languageScriptCode?.trim().toLowerCase();
    if (script === 'hant') return 'zh-Hant';
    if (script === 'hans') return 'zh-Hans';
    const region = locale.regionCode?.trim().toUpperCase();
    if (region && TRADITIONAL_REGIONS.has(region)) return 'zh-Hant';
    return 'zh-Hans';
  }
  return DIRECT[language] ?? null;
}

/**
 * First supported locale in the user's preference order wins; unsupported languages are skipped and
 * nothing matching falls back to English.
 */
export function resolveLanguage(locales: readonly LocaleLike[]): LanguageCode {
  for (const locale of locales) {
    const resolved = resolveLocale(locale);
    if (resolved) return resolved;
  }
  return 'en';
}

export function isLanguageCode(value: unknown): value is LanguageCode {
  return typeof value === 'string' && (LANGUAGE_CODES as readonly string[]).includes(value);
}

export function isLanguageSetting(value: unknown): value is LanguageSetting {
  return value === 'system' || isLanguageCode(value);
}
