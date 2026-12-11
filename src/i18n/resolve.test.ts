import { describe, expect, it } from 'vitest';

import { LANGUAGE_CODES, isLanguageSetting, resolveLanguage, type LocaleLike } from './resolve';

/** Minimal BCP 47 parser: the tests describe locales the way `getLocales()` reports them. */
function locale(tag: string): LocaleLike {
  const [languageCode = '', ...rest] = tag.split(/[-_]/).filter(Boolean);
  let languageScriptCode: string | null = null;
  let regionCode: string | null = null;
  for (const part of rest) {
    if (part.length === 4) languageScriptCode = part;
    else regionCode = part.toUpperCase();
  }
  return {
    languageCode: languageCode.toLowerCase() || null,
    languageScriptCode,
    regionCode,
  };
}

const resolve = (tag: string) => resolveLanguage([locale(tag)]);

describe('resolveLanguage', () => {
  it('resolves Simplified Chinese for mainland tags and explicit Hans scripts', () => {
    expect(resolve('zh')).toBe('zh-Hans');
    expect(resolve('zh-CN')).toBe('zh-Hans');
    expect(resolve('zh-Hans')).toBe('zh-Hans');
    expect(resolve('zh-Hans-CN')).toBe('zh-Hans');
    expect(resolve('zh-SG')).toBe('zh-Hans');
  });

  it('resolves Traditional Chinese for Hant scripts and Taiwan/Hong Kong/Macau regions', () => {
    expect(resolve('zh-TW')).toBe('zh-Hant');
    expect(resolve('zh-HK')).toBe('zh-Hant');
    expect(resolve('zh-MO')).toBe('zh-Hant');
    expect(resolve('zh-Hant')).toBe('zh-Hant');
    expect(resolve('zh-Hant-TW')).toBe('zh-Hant');
  });

  it('prefers the script over the region when both are present', () => {
    expect(resolve('zh-Hans-TW')).toBe('zh-Hans');
    expect(resolve('zh-Hant-CN')).toBe('zh-Hant');
  });

  it('maps the other supported languages by language code', () => {
    expect(resolve('ja-JP')).toBe('ja');
    expect(resolve('ko-KR')).toBe('ko');
    expect(resolve('es-MX')).toBe('es');
    expect(resolve('fr-CA')).toBe('fr');
    expect(resolve('de-AT')).toBe('de');
    expect(resolve('en-GB')).toBe('en');
  });

  it('falls back to English for unsupported and empty input', () => {
    expect(resolve('pt-BR')).toBe('en');
    expect(resolve('')).toBe('en');
    expect(resolveLanguage([])).toBe('en');
    expect(resolveLanguage([{ languageCode: null }])).toBe('en');
  });

  it('skips unsupported locales and keeps the first supported one', () => {
    expect(resolveLanguage([locale('pt-BR'), locale('it-IT'), locale('ja-JP'), locale('fr-FR')])).toBe('ja');
    expect(resolveLanguage([locale('ar-EG'), locale('zh-TW')])).toBe('zh-Hant');
  });

  it('only accepts known languages as a persisted setting', () => {
    for (const code of LANGUAGE_CODES) expect(isLanguageSetting(code)).toBe(true);
    expect(isLanguageSetting('system')).toBe(true);
    expect(isLanguageSetting('pt-BR')).toBe(false);
    expect(isLanguageSetting(undefined)).toBe(false);
  });
});
