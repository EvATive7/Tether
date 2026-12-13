import { describe, expect, it } from 'vitest';
import { backTarget, pageFallback } from './model-sheet-pages';

describe('model sheet navigation', () => {
  it('returns from profiles and config to the provider list, and from more models to config', () => {
    expect(backTarget('profiles', true)).toBe('provider');
    expect(backTarget('config', true)).toBe('provider');
    expect(backTarget('moreModels', true)).toBe('config');
    expect(backTarget('moreModels', false)).toBe('config');
  });

  it('closes at the root or when there is no provider choice', () => {
    expect(backTarget('provider', true)).toBeNull();
    expect(backTarget('config', false)).toBeNull();
  });

  it('returns to the remaining provider when the last profile disappears', () => {
    const pages = { hasProviderPage: true, hasProfiles: false, hasMoreModels: false };
    expect(pageFallback('profiles', pages)).toBe('provider');
    expect(pageFallback('provider', pages)).toBeNull();
    expect(pageFallback('config', pages)).toBeNull();
    expect(pageFallback('profiles', { ...pages, hasProfiles: true })).toBeNull();
  });

  it('falls back to config if the provider page or more models disappear', () => {
    const pages = { hasProviderPage: false, hasProfiles: false, hasMoreModels: false };
    expect(pageFallback('profiles', pages)).toBe('config');
    expect(pageFallback('provider', pages)).toBe('config');
    expect(pageFallback('moreModels', pages)).toBe('config');
  });
});
