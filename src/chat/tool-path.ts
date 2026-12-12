import type { ToolItem } from '@/types';

/** 标题里带文件路径的工具：read / edit / write。 */
const PATH_TITLE_KEYS = new Set(['tool.title.read', 'tool.title.edit', 'tool.title.write']);

/** 工具行对应的文件路径（来自 `{ text }` 之外的参数），没有就返回 undefined。 */
export function toolPath(item: Pick<ToolItem, 'title'>): string | undefined {
  const title = item.title;
  if ('text' in title) return undefined;
  if (!PATH_TITLE_KEYS.has(title.key)) return undefined;
  const path = title.params?.path;
  return typeof path === 'string' && path.trim().length > 0 ? path : undefined;
}
