import type { ToolItem } from '@/types';

/** Tools with file paths in titles include read, edit and write. */
const PATH_TITLE_KEYS = new Set(['tool.title.read', 'tool.title.edit', 'tool.title.write']);

/** File path from structured tool parameters when available, otherwise undefined. */
export function toolPath(item: Pick<ToolItem, 'title'>): string | undefined {
  const title = item.title;
  if ('text' in title) return undefined;
  if (!PATH_TITLE_KEYS.has(title.key)) return undefined;
  const path = title.params?.path;
  return typeof path === 'string' && path.trim().length > 0 ? path : undefined;
}
