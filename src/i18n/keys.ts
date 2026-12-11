import type { ParseKeys } from 'i18next';

/**
 * Every translation key of the source locale (`en.json`), with plural variants resolved the same way
 * `t()` resolves them (i18next's own key parser, so `tool.summary.read` matches `…_one` / `…_other`).
 */
export type TranslationKey = ParseKeys<'translation'>;

/** `LocalizedText` keys are restricted to the subset of keys the data layer may reference. */
export type DataTranslationKey = Extract<TranslationKey, `tool.${string}`>;
