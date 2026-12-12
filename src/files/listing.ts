/**
 * 工作区文件浏览的纯函数：排序（目录优先 + 自然排序）、面包屑、过滤。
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

/** 数字按数值比较，其余按不区分大小写比较（大小写不同时大写优先）。`a2 < a10`。 */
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
    // 只差大小写时大写优先（用码点比较，不依赖 ICU 的 locale 行为）。
    if (a !== b) return a < b ? -1 : 1;
  }
  return leftParts.length - rightParts.length;
}

/** 目录在前、文件在后，各自按名称自然排序。 */
export function sortEntries<T extends FileEntry>(entries: readonly T[]): T[] {
  return [...entries].sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'directory' ? -1 : 1;
    return naturalCompare(a.name, b.name);
  });
}

/** 只过滤当前目录：名称包含查询串（不区分大小写）。 */
export function filterEntries<T extends FileEntry>(entries: readonly T[], query: string): T[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [...entries];
  return entries.filter((entry) => entry.name.toLowerCase().includes(needle));
}

function splitPath(path: string): string[] {
  return path.split(/[\\/]+/).filter((segment) => segment.length > 0 && segment !== '.');
}

/** 上一级目录；已经在根目录时返回根目录。 */
export function parentDirectory(path: string): string {
  const segments = splitPath(path);
  if (segments.length <= 1) return DIRECTORY_ROOT;
  return segments.slice(0, -1).join('/');
}

export function isDirectoryRoot(path: string): boolean {
  return splitPath(path).length === 0;
}

/** 面包屑：根 + 逐层路径。`name` 由调用方决定根怎么显示。 */
export function breadcrumbs(path: string): { name: string; path: string }[] {
  const segments = splitPath(path);
  const trail = [{ name: DIRECTORY_ROOT, path: DIRECTORY_ROOT }];
  for (let index = 0; index < segments.length; index += 1) {
    trail.push({ name: segments[index]!, path: segments.slice(0, index + 1).join('/') });
  }
  return trail;
}

/** 子目录路径：`src/chat`；根目录的子项不带前缀。 */
export function joinDirectory(parent: string, name: string): string {
  const segments = splitPath(parent);
  return [...segments, name].join('/');
}

/** 文件行右侧的元信息：大小 + 相对修改时间。`now` 为 0 时只显示大小。 */
export function entryMeta(entry: FileEntry, now: number, locale: string): string {
  if (entry.kind === 'directory') return '';
  const size = formatBytes(entry.size, locale);
  const modified = now > 0 ? formatRelativeTime(entry.modifiedAt, now, locale) : '';
  return [size, modified].filter(Boolean).join(' · ');
}
