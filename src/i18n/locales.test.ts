import { describe, expect, it } from 'vitest';

import de from './locales/de.json';
import en from './locales/en.json';
import es from './locales/es.json';
import fr from './locales/fr.json';
import ja from './locales/ja.json';
import ko from './locales/ko.json';
import zhHans from './locales/zh-Hans.json';
import zhHant from './locales/zh-Hant.json';
import { LANGUAGE_CODES } from './resolve';

const LOCALES = {
  en,
  'zh-Hans': zhHans,
  'zh-Hant': zhHant,
  ja,
  ko,
  es,
  fr,
  de,
} as const;

type Json = string | { [key: string]: Json };

/** `{ chat: { newChat: 'New chat' } }` → `{ 'chat.newChat': 'New chat' }`. */
function flatten(value: Json, prefix = ''): Record<string, string> {
  if (typeof value === 'string') return { [prefix]: value };
  const out: Record<string, string> = {};
  for (const [key, nested] of Object.entries(value)) {
    Object.assign(out, flatten(nested as Json, prefix ? `${prefix}.${key}` : key));
  }
  return out;
}

function placeholders(value: string): string[] {
  return [...value.matchAll(/\{\{\s*([\w.]+)\s*\}\}/g)].map((match) => match[1]!).sort();
}

const source = flatten(en as Json);
const sourceKeys = Object.keys(source).sort();

describe('locale resources', () => {
  it('ships exactly the supported languages', () => {
    expect(Object.keys(LOCALES).sort()).toEqual([...LANGUAGE_CODES].sort());
  });

  it('every locale has exactly the same key set as the English source', () => {
    for (const [language, json] of Object.entries(LOCALES)) {
      const keys = Object.keys(flatten(json as Json)).sort();
      expect({ language, missing: sourceKeys.filter((key) => !keys.includes(key)) }).toEqual({ language, missing: [] });
      expect({ language, extra: keys.filter((key) => !sourceKeys.includes(key)) }).toEqual({ language, extra: [] });
    }
  });

  it('no locale has empty or untranslated-empty values', () => {
    for (const [language, json] of Object.entries(LOCALES)) {
      const empty = Object.entries(flatten(json as Json))
        .filter(([, value]) => value.trim().length === 0)
        .map(([key]) => key);
      expect({ language, empty }).toEqual({ language, empty: [] });
    }
  });

  it('keeps the same interpolation placeholders as the English source', () => {
    for (const [language, json] of Object.entries(LOCALES)) {
      const mismatched = Object.entries(flatten(json as Json))
        .filter(([key, value]) => placeholders(value).join('|') !== placeholders(source[key] ?? '').join('|'))
        .map(([key, value]) => ({ key, expected: placeholders(source[key] ?? ''), actual: placeholders(value) }));
      expect({ language, mismatched }).toEqual({ language, mismatched: [] });
    }
  });

  it('provides both singular and plural forms for every plural key', () => {
    const pluralBases = sourceKeys
      .filter((key) => /_(one|other)$/.test(key))
      .map((key) => key.replace(/_(one|other)$/, ''));
    const incomplete = pluralBases.filter((base) =>
      !LANGUAGE_CODES.every((language) => {
        const keys = flatten(LOCALES[language] as Json);
        return typeof keys[`${base}_one`] === 'string' && typeof keys[`${base}_other`] === 'string';
      }));
    expect(incomplete).toEqual([]);
  });
});
