import { describe, expect, it } from 'vitest';

import { formatRelativeTime } from './time';

const now = Date.parse('2026-05-01T12:00:00Z');
const ago = (ms: number) => new Date(now - ms).toISOString();

describe('formatRelativeTime', () => {
  it('formats the recent past in seconds, minutes and hours', () => {
    expect(formatRelativeTime(ago(5_000), now, 'en')).toBe('5 seconds ago');
    expect(formatRelativeTime(ago(120_000), now, 'en')).toBe('2 minutes ago');
    expect(formatRelativeTime(ago(2 * 3_600_000), now, 'en')).toBe('2 hours ago');
  });

  it('formats days, months and years', () => {
    expect(formatRelativeTime(ago(3 * 86_400_000), now, 'en')).toBe('3 days ago');
    expect(formatRelativeTime(ago(60 * 86_400_000), now, 'en')).toBe('2 months ago');
    expect(formatRelativeTime(ago(800 * 86_400_000), now, 'en')).toBe('2 years ago');
  });

  it('follows the requested locale', () => {
    expect(formatRelativeTime(ago(3 * 86_400_000), now, 'zh-Hans')).toBe('3天前');
  });

  it('returns an empty string for missing or unparsable values', () => {
    expect(formatRelativeTime(undefined, now, 'en')).toBe('');
    expect(formatRelativeTime('not a date', now, 'en')).toBe('');
  });
});
