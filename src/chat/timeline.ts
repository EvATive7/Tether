import type {
  AssistantItem,
  ConversationStatus,
  PermissionItem,
  TimelineItem,
  ToolItem,
  TurnEndItem,
  UserItem,
} from '@/types';
import { continuesTimelineTurn } from '@getpaseo/protocol/timeline-turn';

export type Row =
  | { type: 'user'; key: string; item: UserItem }
  | { type: 'text'; key: string; item: AssistantItem }
  | { type: 'permission'; key: string; item: PermissionItem }
  /** Collapse reasoning, tools, intermediate replies and resolved approvals before the final answer. */
  | { type: 'process'; key: string; items: TimelineItem[]; running: boolean }
  /** Keep compaction visible in place as a divider. */
  | { type: 'compaction'; key: string; item: ToolItem }
  /** Keep errors separate at the end of the turn. Retain the user message for retries. */
  | { type: 'error'; key: string; item: AssistantItem; user?: UserItem }
  | { type: 'end'; key: string; item: TurnEndItem; copyText: string; selectIds: string[] }
  | { type: 'working'; key: string };

/** Group consecutive tool calls and give other steps their own rows. */
export type ProcessPart =
  | { type: 'tools'; key: string; items: ToolItem[] }
  | { type: 'item'; key: string; item: Exclude<TimelineItem, ToolItem | UserItem | TurnEndItem> };

/**
 * Group by turn: trailing assistant messages are the final answer and remain visible.
 * Collapse preceding entries into one process row, followed by pending approvals and questions.
 * Reuse unchanged row objects to avoid rerenders.
 */
export function buildRows(items: TimelineItem[], status: ConversationStatus): Row[] {
  const rows: Row[] = [];
  let turn: TimelineItem[] = [];
  let turnUser: UserItem | undefined;
  const flush = (active: boolean) => {
    if (turn.length) pushTurn(rows, turn, active, turnUser);
    turn = [];
  };
  let turnId: string | undefined;
  for (const item of items) {
    if (item.kind === 'user') {
      const continues = (turnUser !== undefined || turn.length > 0) && !turn.some((entry) => entry.kind === 'turn_end')
        && (item.continuesTimelineTurn || continuesTimelineTurn(turnId, item.turnId, true));
      if (continues) {
        turn.push(item);
      } else {
        flush(false);
        turnUser = item;
        rows.push(reuse({ type: 'user', key: item.id, item }));
        turnId = undefined;
      }
    } else turn.push(item);
    if ('turnId' in item && item.turnId) turnId = item.turnId;
  }
  const compacting = turn.some(isCompactionRunning);
  const last = turn.at(-1)?.kind === 'user'
    ? turn.findLast((item) => item.kind !== 'user') ?? items.at(-1)
    : items.at(-1);
  flush(status !== 'idle');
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

function isErrorItem(item: TimelineItem): item is AssistantItem & { error: true } {
  return item.kind === 'assistant' && item.error === true;
}

function isCompactionRunning(item: TimelineItem): item is ToolItem {
  return item.kind === 'tool' && item.compaction === true && item.status === 'running';
}

function pushTurn(rows: Row[], turn: TimelineItem[], active: boolean, turnUser?: UserItem): void {
  const end = turn.find((item): item is TurnEndItem => item.kind === 'turn_end');
  const body = turn.filter((item) => item.kind !== 'turn_end');
  const errors = body.filter(isErrorItem);
  // Notifications are visible, but do not decide which text is the final answer.
  const rest = body.filter((item) => !isErrorItem(item) && !(item.kind === 'assistant' && item.notification));
  let split = rest.length;
  while (split > 0 && rest[split - 1]!.kind === 'assistant') split -= 1;
  const answer = rest.slice(split) as AssistantItem[];
  const answers = new Set<TimelineItem>(answer);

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
  for (const item of body) {
    if (isErrorItem(item)) continue;
    if (item.kind === 'user' || (item.kind === 'assistant' && (item.notification || answers.has(item)))) {
      flushSegment(false);
      rows.push(reuse(item.kind === 'user' ? { type: 'user', key: item.id, item } : { type: 'text', key: item.id, item }));
    } else if (item.kind === 'tool' && item.compaction) {
      flushSegment(false);
      rows.push(reuse({ type: 'compaction', key: item.id, item }));
    } else {
      segment.push(item);
    }
  }
  flushSegment(active && !end && answer.length === 0);
  for (const item of errors) {
    rows.push(reuse({ type: 'error', key: item.id, item, ...(turnUser ? { user: turnUser } : {}) }));
  }
  if (end) {
    // Copy or select the final answer, falling back to all assistant text in the turn.
    const texts = answer.length
      ? answer
      : body.filter((item): item is AssistantItem => item.kind === 'assistant' && !item.error && !item.notification);
    rows.push(reuse({
      type: 'end',
      key: end.id,
      item: end,
      copyText: texts.map((item) => item.text).join('\n\n'),
      selectIds: texts.map((item) => item.id),
    }));
  }
}

/** Child rows for an expanded group. */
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

// Cache rows by timeline item identity to skip rendering unchanged rows.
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
    } else if (old.type === 'error' && row.type === 'error') {
      same = old.user === row.user;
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
