import type { TFunction } from 'i18next';

import type { LocalizedText, ToolSection } from '@/types';

/** Renders a `LocalizedText` at the UI boundary; raw `{ text }` values pass through untouched. */
export function renderLocalized(t: TFunction, value: LocalizedText | undefined): string {
  if (!value) return '';
  if ('text' in value) return value.text;
  const translate = t as unknown as (key: string, params?: Record<string, string | number>) => string;
  return translate(value.key, value.params);
}

/** Renders a labeled section, dropping the label when there is none. */
export function renderSection(t: TFunction, section: ToolSection): { label?: string; value: string } {
  return {
    label: section.label ? renderLocalized(t, section.label) : undefined,
    value: renderLocalized(t, section.value),
  };
}
