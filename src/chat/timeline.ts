import type {
  AssistantItem,
  ConversationStatus,
  PermissionItem,
  ThinkingItem,
  TimelineItem,
  ToolItem,
  TurnEndItem,
  UserItem,
} from '@/types';

export type Row =
  | { type: 'user'; key: string; item: UserItem }
  | { type: 'thinking'; key: string; item: ThinkingItem }
  | { type: 'tools'; key: string; items: ToolItem[] }
  | { type: 'text'; key: string; item: AssistantItem }
  | { type: 'permission'; key: string; item: PermissionItem }
  | { type: 'end'; key: string; item: TurnEndItem; copyText: string; selectIds: string[] }
  | { type: 'working'; key: string };

/** 把 timeline 拼成列表行：连续的工具调用合并成一组；未变化的行复用旧对象，避免重绘。 */
export function buildRows(items: TimelineItem[], status: ConversationStatus): Row[] {
  const rows: Row[] = [];
  let turnText: string[] = [];
  let turnIds: string[] = [];
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    switch (it.kind) {
      case 'user':
        turnText = [];
        turnIds = [];
        rows.push(reuse({ type: 'user', key: it.id, item: it }));
        break;
      case 'thinking':
        rows.push(reuse({ type: 'thinking', key: it.id, item: it }));
        break;
      case 'assistant':
        turnText.push(it.text);
        turnIds.push(it.id);
        rows.push(reuse({ type: 'text', key: it.id, item: it }));
        break;
      case 'permission':
        rows.push(reuse({ type: 'permission', key: it.id, item: it }));
        break;
      case 'turn_end':
        rows.push(reuse({ type: 'end', key: it.id, item: it, copyText: turnText.join('\n\n'), selectIds: turnIds }));
        break;
      case 'tool': {
        const group: ToolItem[] = [it];
        while (items[i + 1]?.kind === 'tool') group.push(items[++i] as ToolItem);
        rows.push(reuse({ type: 'tools', key: group[0].id, items: group }));
        break;
      }
    }
  }
  const last = items[items.length - 1];
  const busy =
    status === 'running' &&
    last &&
    !(last.kind === 'assistant' && last.streaming) &&
    !(last.kind === 'thinking' && !last.done) &&
    !(last.kind === 'tool' && last.status === 'running');
  if (busy) rows.push(reuse({ type: 'working', key: 'working' }));
  return rows;
}

// 以 timeline 条目对象为键缓存行：条目没变，行对象就不变，对应的行组件不会重绘。
const cache = new WeakMap<object, Row>();
const WORKING: Row = { type: 'working', key: 'working' };

function reuse(row: Row): Row {
  if (row.type === 'working') return WORKING;
  const anchor = row.type === 'tools' ? row.items[0] : row.item;
  const old = cache.get(anchor);
  let same = false;
  if (old && old.type === row.type) {
    if (old.type === 'tools' && row.type === 'tools') {
      same = old.items.length === row.items.length && old.items.every((x, i) => x === row.items[i]);
    } else if (old.type === 'end' && row.type === 'end') {
      same = old.copyText === row.copyText && old.selectIds.length === row.selectIds.length
        && old.selectIds.every((id, i) => id === row.selectIds[i]);
    } else {
      same = true;
    }
  }
  if (same) return old!;
  cache.set(anchor, row);
  return row;
}
