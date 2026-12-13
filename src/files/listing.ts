/**
 * Pure directory-first sorting, breadcrumb and filtering helpers.
 */

import { formatBytes } from './format';
import { formatRelativeTime } from '../i18n/time';

export const DIRECTORY_ROOT = '.';

export type FileEntry = {
  name: string;
  path: string;
  kind: 'file' | 'directory';
  size: number;
  modifiedAt: string;
};

/** Compare numbers numerically and text case-insensitively, breaking ties uppercase first. */
export function naturalCompare(left: string, right: string): number {
  const leftParts = left.match(/\d+|\D+/g) ?? [];
  const rightParts = right.match(/\d+|\D+/g) ?? [];
  const length = Math.min(leftParts.length, rightParts.length);
  for (let index = 0; index < length; index += 1) {
    const a = leftParts[index]!;
    const b = rightParts[index]!;
    const aNumeric = /^\d+$/.test(a);
    const bNumeric = /^\d+$/.test(b);
    if (aNumeric && bNumeric) {
      const diff = Number(a) - Number(b);
      if (diff !== 0) return diff;
      continue;
    }
    const diff = a.toLowerCase().localeCompare(b.toLowerCase());
    if (diff !== 0) return diff;
    // Use code points for uppercase-first ties to avoid ICU locale differences.
    if (a !== b) return a < b ? -1 : 1;
  }
  return leftParts.length - rightParts.length;
}

/** Sort directories before files and use natural name order within each group. */
export function sortEntries<T extends FileEntry>(entries: readonly T[]): T[] {
  return [...entries].sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'directory' ? -1 : 1;
    return naturalCompare(a.name, b.name);
  });
}

/** Filter only the current directory by case-insensitive substring. */
export function filterEntries<T extends FileEntry>(entries: readonly T[], query: string): T[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [...entries];
  return entries.filter((entry) => entry.name.toLowerCase().includes(needle));
}

function splitPath(path: string): string[] {
  return path.split(/[\\/]+/).filter((segment) => segment.length > 0 && segment !== '.');
}

/** Parent directory, staying at the root when already there. */
export function parentDirectory(path: string): string {
  const segments = splitPath(path);
  if (segments.length <= 1) return DIRECTORY_ROOT;
  return segments.slice(0, -1).join('/');
}

export function isDirectoryRoot(path: string): boolean {
  return splitPath(path).length === 0;
}

/** Build breadcrumbs from a caller-named root through each path segment. */
export function breadcrumbs(path: string): { name: string; path: string }[] {
  const segments = splitPath(path);
  const trail = [{ name: DIRECTORY_ROOT, path: DIRECTORY_ROOT }];
  for (let index = 0; index < segments.length; index += 1) {
    trail.push({ name: segments[index]!, path: segments.slice(0, index + 1).join('/') });
  }
  return trail;
}

/** Child paths such as src/chat omit the prefix at the root. */
export function joinDirectory(parent: string, name: string): string {
  const segments = splitPath(parent);
  return [...segments, name].join('/');
}

/** Show size and relative modification time on the right. Omit time when now is zero. */
export function entryMeta(entry: FileEntry, now: number, locale: string): string {
  if (entry.kind === 'directory') return '';
  const size = formatBytes(entry.size, locale);
  const modified = now > 0 ? formatRelativeTime(entry.modifiedAt, now, locale) : '';
  return [size, modified].filter(Boolean).join(' · ');
}
