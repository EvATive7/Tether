/**
 * Use Intl.RelativeTimeFormat for localized relative times.
 */
export function formatRelativeTime(iso: string | undefined | null, now: number, locale: string): string {
  if (!iso) return '';
  const timestamp = Date.parse(iso);
  if (!Number.isFinite(timestamp)) return '';
  try {
    const format = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
    const seconds = Math.round((timestamp - now) / 1000);
    const abs = Math.abs(seconds);
    if (abs < 45) return format.format(seconds, 'second');
    if (abs < 2700) return format.format(Math.round(seconds / 60), 'minute');
    if (abs < 79_200) return format.format(Math.round(seconds / 3600), 'hour');
    if (abs < 2_592_000) return format.format(Math.round(seconds / 86_400), 'day');
    if (abs < 31_536_000) return format.format(Math.round(seconds / 2_592_000), 'month');
    return format.format(Math.round(seconds / 31_536_000), 'year');
  } catch {
    return '';
  }
}
