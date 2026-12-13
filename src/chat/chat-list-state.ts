import type { ConversationStatus, TimelineItem } from '@/types';

export type ListSnapshot = {
  id: string;
  items: TimelineItem[];
  status: ConversationStatus;
  loaded: boolean;
  offline?: boolean;
};

export function isStreamingChange(previous: ListSnapshot, next: ListSnapshot): boolean {
  const last = next.items.at(-1);
  return previous.id === next.id && previous.status === next.status && previous.loaded === next.loaded
    && next.items.length === previous.items.length && !!last && last.id === previous.items.at(-1)?.id
    && (last.kind === 'assistant' && !!last.streaming || last.kind === 'thinking' && !last.done)
    && next.items.every((item, index) => index === next.items.length - 1 || item === previous.items[index]);
}

export type TailChange = {
  follow: 'none' | 'tail' | 'send';
  fresh: TimelineItem[];
};

const unchanged: TailChange = { follow: 'none', fresh: [] };

export function tailChange(previous: ListSnapshot, next: ListSnapshot): TailChange {
  const before = previous.items.at(-1);
  const after = next.items.at(-1);
  if (!after || previous.items === next.items) return unchanged;
  if (before?.id === after.id) {
    if (after.kind === 'user' && before.kind === 'user' && before.sendStatus === 'failed' && after.sendStatus === 'sending') {
      return { follow: 'send', fresh: [] };
    }
    const grew = (before.kind === 'assistant' && after.kind === 'assistant' && (before.streaming || after.streaming)
      || before.kind === 'thinking' && after.kind === 'thinking' && (!before.done || !after.done))
      && after.text.length > before.text.length;
    return grew ? { follow: 'tail', fresh: [] } : unchanged;
  }
  const anchor = before ? next.items.findLastIndex((item) => item.id === before.id) : -1;
  // A replacement or rewind isn't an append. Only a local send may override a detached viewport.
  const appended = before && anchor < 0 ? [] : next.items.slice(anchor + 1);
  if (!appended.length) return unchanged;
  const local = appended.filter((item) => item.kind === 'user' && !item.seqRange
    && (item.sendStatus === 'sending' || item.sendStatus === 'sent'));
  const fresh = previous.loaded ? appended : local;
  if (local.length) return { follow: 'send', fresh };
  return { follow: 'tail', fresh };
}

export function initialDataReady(snapshot: ListSnapshot, failed: boolean): boolean {
  return snapshot.loaded || failed || (!!snapshot.offline && snapshot.items.length > 0)
    || snapshot.items.some((item) => item.kind === 'user' && !item.seqRange && item.sendStatus === 'sending');
}

export function initialPosition(
  loaded: boolean, rows: number, measured: boolean, viewport: number, content: number, offset: number,
): 'wait' | 'align' | 'show' {
  if (!loaded) return 'wait';
  if (!rows) return 'show';
  if (viewport <= 0 || content <= 0) return 'wait';
  if (!measured || offset + viewport + 2 < content) return 'align';
  return 'show';
}

export type ListView = {
  snapshot: ListSnapshot;
  change: TailChange;
  freshIds: ReadonlySet<string>;
};

export function advanceList(previous: ListView | undefined, snapshot: ListSnapshot, isNew = false): ListView {
  const before = previous?.snapshot;
  if (before && before.id === snapshot.id && before.items === snapshot.items && before.status === snapshot.status
    && before.loaded === snapshot.loaded && before.offline === snapshot.offline) return previous;
  // A status update can be batched with a send. Keep the same event reference, without replaying it.
  if (previous && before?.items === snapshot.items && before.id === snapshot.id) return { ...previous, snapshot };
  const change = tailChange(before ?? (isNew ? { ...snapshot, items: [] } : snapshot), snapshot);
  const freshIds = previous?.freshIds ?? new Set<string>();
  return {
    snapshot, change,
    freshIds: change.fresh.length ? new Set([...freshIds, ...change.fresh.map((item) => item.id)]) : freshIds,
  };
}

export function shouldFollow(change: TailChange['follow'], attached: boolean, loadingOlder: boolean): boolean {
  return change === 'send' || change === 'tail' && attached && !loadingOlder;
}
