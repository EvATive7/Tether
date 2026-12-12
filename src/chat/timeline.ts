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
  /** 上下文压缩：不进折叠，就地作为分隔行显示。 */
  | { type: 'compaction'; key: string; item: ToolItem }
  /** 本轮的错误卡片：不进折叠、不算最终回答，排在轮末。`user` 是这一轮的用户消息（重试用）。 */
  | { type: 'error'; key: string; item: AssistantItem; user?: UserItem }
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
  let turnUser: UserItem | undefined;
  const flush = (isLast: boolean) => {
    if (turn.length) pushTurn(rows, turn, isLast && status !== 'idle', turnUser);
    turn = [];
  };
  for (const item of items) {
    if (item.kind === 'user') {
      flush(false);
      turnUser = item;
      rows.push(reuse({ type: 'user', key: item.id, item }));
    } else {
      turn.push(item);
    }
  }
  flush(true);
  const last = items[items.length - 1];
  // 正在压缩时压缩行自己就是进度，不再额外显示「工作中」三点。
  // 只看最后一轮：历史里残留的 running 压缩行不能让三点永远消失。
  const compacting = currentTurnItems(items).some((item) => isCompactionRunning(item));
  const busy =
    status === 'running' &&
    last &&
    !compacting &&
    !(last.kind === 'assistant' && last.streaming) &&
    !(last.kind === 'thinking' && !last.done) &&
    !(last.kind === 'tool' && last.status === 'running');
  if (busy) rows.push(reuse({ type: 'working', key: 'working' }));
  return rows;
}

function isErrorItem(item: TimelineItem): item is AssistantItem {
  return item.kind === 'assistant' && item.error === true;
}

function isCompactionRunning(item: TimelineItem): item is ToolItem {
  return item.kind === 'tool' && item.compaction === true && item.status === 'running';
}

/** 最后一轮（最后一条用户消息之后）的条目。 */
function currentTurnItems(items: readonly TimelineItem[]): TimelineItem[] {
  for (let index = items.length - 1; index >= 0; index -= 1) {
    if (items[index]!.kind === 'user') return items.slice(index + 1);
  }
  return [...items];
}

function pushTurn(rows: Row[], turn: TimelineItem[], active: boolean, turnUser?: UserItem): void {
  const end = turn.find((item): item is TurnEndItem => item.kind === 'turn_end');
  const body = turn.filter((item) => item.kind !== 'turn_end');
  // 错误条目永远不折叠、也不算最终回答：先抽出来，最后放到轮末。
  const errors = body.filter(isErrorItem);
  const rest = errors.length ? body.filter((item) => !isErrorItem(item)) : body;
  // 最终回答 = 最后一个非 assistant 条目之后的 assistant 文本。
  let split = rest.length;
  while (split > 0 && rest[split - 1]!.kind === 'assistant') split -= 1;
  const process = rest.slice(0, split);
  const answer = rest.slice(split) as AssistantItem[];
  const retryUser = turnUser;

  // 压缩行把这一轮切开：它之前的条目组成一个 process，之后的另起一个；最终回答判定不受影响。
  let segment: TimelineItem[] = [];
  const flushSegment = (running: boolean) => {
    if (!segment.length) return;
    const waiting = segment.filter(
      (item): item is PermissionItem => item.kind === 'permission' && item.status === 'pending',
    );
    const folded = waiting.length ? segment.filter((item) => !waiting.includes(item as PermissionItem)) : segment;
    if (folded.length) {
      rows.push(reuse({ type: 'process', key: `process:${folded[0]!.id}`, items: folded, running }));
    }
    for (const item of waiting) rows.push(reuse({ type: 'permission', key: item.id, item }));
    segment = [];
  };
  for (const item of process) {
    if (item.kind === 'tool' && item.compaction) {
      flushSegment(false);
      rows.push(reuse({ type: 'compaction', key: item.id, item }));
      continue;
    }
    segment.push(item);
  }
  flushSegment(active && !end && answer.length === 0);
  for (const item of answer) rows.push(reuse({ type: 'text', key: item.id, item }));
  for (const item of errors) {
    rows.push(reuse({ type: 'error', key: item.id, item, ...(retryUser ? { user: retryUser } : {}) }));
  }
  if (end) {
    // 复制 / 选择文本只针对最终回答；整轮没有最终回答时退回到这一轮全部的 assistant 文本。
    const texts = answer.length
      ? answer
      : body.filter((item): item is AssistantItem => item.kind === 'assistant' && !item.error);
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
