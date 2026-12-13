export type Page = 'provider' | 'profiles' | 'config' | 'moreModels';

export function backTarget(page: Page, canChooseProvider: boolean): Page | null {
  if (page === 'moreModels') return 'config';
  if (page === 'profiles' || (page === 'config' && canChooseProvider)) return 'provider';
  return null;
}

type AvailablePages = { hasProviderPage: boolean; hasProfiles: boolean; hasMoreModels: boolean };

export function pageFallback(page: Page, available: AvailablePages): Page | null {
  if ((page === 'profiles' || page === 'provider') && !available.hasProviderPage) return 'config';
  if (page === 'profiles' && !available.hasProfiles) return 'provider';
  if (page === 'moreModels' && !available.hasMoreModels) return 'config';
  return null;
}
