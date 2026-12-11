import type { TFunction } from 'i18next';
import { describe, expect, it } from 'vitest';

import en from './locales/en.json';
import { renderLocalized, renderSection } from './render';
import type { LocalizedText } from '@/types';

/** Minimal `t()` over the English resources so the render helpers stay testable without native deps. */
const t = ((key: string, params?: Record<string, string | number>) => {
  const raw = key.split('.').reduce<unknown>(
    (value, part) => (value && typeof value === 'object' ? (value as Record<string, unknown>)[part] : undefined),
    en,
  );
  if (typeof raw !== 'string') throw new Error(`missing key: ${key}`);
  return raw.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_match, name: string) => String(params?.[name] ?? ''));
}) as unknown as TFunction;

const local = (key: string, params?: Record<string, string | number>): LocalizedText =>
  (params ? { key, params } : { key }) as LocalizedText;

describe('renderLocalized', () => {
  it('renders translation keys with their parameters', () => {
    expect(renderLocalized(t, local('tool.title.command', { command: 'pwd' }))).toBe('Run pwd');
    expect(renderLocalized(t, local('tool.label.directory'))).toBe('Directory');
  });

  it('passes raw text through untouched', () => {
    expect(renderLocalized(t, { text: 'npm test' })).toBe('npm test');
  });

  it('renders nothing for a missing value', () => {
    expect(renderLocalized(t, undefined)).toBe('');
  });
});

describe('renderSection', () => {
  it('renders both the label and the value', () => {
    expect(renderSection(t, {
      label: local('tool.label.original'),
      value: { text: '- old' },
    })).toEqual({ label: 'Original', value: '- old' });
  });

  it('omits the label when there is none', () => {
    expect(renderSection(t, { value: { text: '$ pwd' } })).toEqual({ label: undefined, value: '$ pwd' });
  });
});
