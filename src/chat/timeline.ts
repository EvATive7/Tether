import type {
  AssistantItem,
  ConversationStatus,
  PermissionItem,
  TimelineItem,
  ToolItem,
  TurnEndItem,
  UserItem,
} from '@/types';

export type Row =
  | { type: 'user'; key: string; item: UserItem }
  | { type: 'text'; key: string; item: AssistantItem }
  | { type: 'permission'; key: string; item: PermissionItem }
  /** 一轮里最终回答之前的全部中间过程（思考、工具、中间回复、已处理的审批），折叠成一行。 */
  | { type: 'process'; key: string; items: TimelineItem[]; running: boolean }
  | { type: 'end'; key: string; item: TurnEndItem; copyText: string; selectIds: string[] }
  | { type: 'working'; key: string };

/** 折叠块内部的子行：连续的工具调用合并成一组，其余条目各占一行。 */
export type ProcessPart =
  | { type: 'tools'; key: string; items: ToolItem[] }
  | { type: 'item'; key: string; item: Exclude<TimelineItem, ToolItem | UserItem | TurnEndItem> };

/**
 * 把 timeline 拼成列表行。按轮（两条用户消息之间）处理：末尾连续的 assistant 文本是最终回答，照常显示；
 * 它之前的所有条目折叠成一个 process 行。还在等用户操作的审批 / 提问不折叠，紧跟在 process 行之后。
 * 未变化的行复用旧对象，避免重绘。
 */
export function buildRows(items: TimelineItem[], status: ConversationStatus): Row[] {
  const rows: Row[] = [];
  let turn: TimelineItem[] = [];
  const flush = (isLast: boolean) => {
    if (turn.length) pushTurn(rows, turn, isLast && status !== 'idle');
    turn = [];
  };
  for (const item of items) {
    if (item.kind === 'user') {
      flush(false);
      rows.push(reuse({ type: 'user', key: item.id, item }));
    } else {
      turn.push(item);
    }
  }
  flush(true);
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

function pushTurn(rows: Row[], turn: TimelineItem[], active: boolean): void {
  const end = turn.find((item): item is TurnEndItem => item.kind === 'turn_end');
  const body = turn.filter((item) => item.kind !== 'turn_end');
  // 最终回答 = 最后一个非 assistant 条目之后的 assistant 文本。
  let split = body.length;
  while (split > 0 && body[split - 1]!.kind === 'assistant') split -= 1;
  const process = body.slice(0, split);
  const answer = body.slice(split) as AssistantItem[];
  const waiting = process.filter((item): item is PermissionItem => item.kind === 'permission' && item.status === 'pending');
  const folded = waiting.length ? process.filter((item) => !waiting.includes(item as PermissionItem)) : process;
  if (folded.length) {
    rows.push(reuse({ type: 'process', key: `process:${folded[0]!.id}`, items: folded, running: active && !end && answer.length === 0 }));
  }
  for (const item of waiting) rows.push(reuse({ type: 'permission', key: item.id, item }));
  for (const item of answer) rows.push(reuse({ type: 'text', key: item.id, item }));
  if (end) {
    // 复制 / 选择文本只针对最终回答；整轮没有最终回答时退回到这一轮全部的 assistant 文本。
    const texts = answer.length ? answer : body.filter((item): item is AssistantItem => item.kind === 'assistant');
    rows.push(reuse({
      type: 'end',
      key: end.id,
      item: end,
      copyText: texts.map((item) => item.text).join('\n\n'),
      selectIds: texts.map((item) => item.id),
    }));
  }
}

/** 折叠块展开后的子行。 */
export function processParts(items: readonly TimelineItem[]): ProcessPart[] {
  const parts: ProcessPart[] = [];
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index]!;
    if (item.kind === 'tool') {
      const group: ToolItem[] = [item];
      while (items[index + 1]?.kind === 'tool') group.push(items[++index] as ToolItem);
      parts.push({ type: 'tools', key: group[0]!.id, items: group });
    } else if (item.kind !== 'user' && item.kind !== 'turn_end') {
      parts.push({ type: 'item', key: item.id, item });
    }
  }
  return parts;
}

// 以 timeline 条目对象为键缓存行：条目没变，行对象就不变，对应的行组件不会重绘。
const cache = new WeakMap<object, Row>();
const WORKING: Row = { type: 'working', key: 'working' };

function reuse(row: Row): Row {
  if (row.type === 'working') return WORKING;
  const anchor = row.type === 'process' ? row.items[0]! : row.item;
  const old = cache.get(anchor);
  let same = false;
  if (old && old.type === row.type) {
    if (old.type === 'process' && row.type === 'process') {
      same = old.running === row.running
        && old.items.length === row.items.length && old.items.every((x, i) => x === row.items[i]);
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
