import type { SessionOutboundMessage } from '@getpaseo/protocol/messages';
import { createStore } from 'zustand/vanilla';

import type { TimelineItem } from '@/types';
import type { CachedCursor } from './cache';
import { mapTimelineItem, mergeTimelineItems } from './mappers';
import type { MobileDaemonClient } from './sdk';
import type { ProviderChild } from './subagents';
import { mergeTimelinePage } from './timeline-sync';

type Client = Pick<MobileDaemonClient, 'observeEvents' | 'listProviderSubagents' | 'fetchProviderSubagentTimeline'>;
type Update = Extract<SessionOutboundMessage, { type: 'agent.provider_subagents.update' }>['payload'];
type Chunk = Extract<Update, { kind: 'timeline' }>;
type Timeline = { id: string; items: TimelineItem[]; cursor?: CachedCursor; failed?: boolean };
type State = { parentId?: string; tools: ProviderChild[]; timeline?: Timeline };

/** Only the open chat owns a provider list and at most one read-only timeline. */
export class RuntimeSubagents {
  readonly store = createStore<State>(() => ({ tools: [] }));
  private client?: Client;
  private release?: () => void;
  private pendingPage?: Chunk[];

  stop() {
    this.release?.();
    this.release = undefined;
    this.client = undefined;
    this.pendingPage = undefined;
    this.store.setState({ tools: [] }, true);
  }

  watch(client: Client, parentId: string) {
    if (this.client === client && this.store.getState().parentId === parentId) return;
    if (this.client) this.stop();
    this.client = client;
    this.store.setState({ parentId });
    const feed = client.observeEvents(['agent.provider_subagents.update']);
    let pending: Map<string, ProviderChild | null> | undefined;
    const unsubscribe = feed.subscribe({
      snapshot: () => {
        // The feed re-snapshots on reconnect. Replay concurrent edits over the list response.
        const changes = new Map<string, ProviderChild | null>();
        pending = changes;
        void client.listProviderSubagents(parentId).then(({ subagents }) => {
          if (pending !== changes) return;
          const list = new Map(subagents.map((item) => [item.id, item]));
          for (const [id, child] of changes) {
            if (child) list.set(id, child);
            else list.delete(id);
          }
          this.store.setState({ tools: [...list.values()] });
        }).catch(() => undefined).finally(() => {
          if (pending === changes) pending = undefined;
        });
        if (this.store.getState().timeline) void this.refresh();
      },
      update: (message) => {
        if (message.type !== 'agent.provider_subagents.update') return;
        const update = message.payload;
        if ((update.kind === 'upsert' ? update.subagent.parentAgentId : update.parentAgentId) !== parentId) return;
        const { tools, timeline } = this.store.getState();
        if (update.kind === 'timeline') {
          if (timeline?.id !== update.subagentId) return;
          if (this.pendingPage) this.pendingPage.push(update);
          else this.append(update);
          return;
        }
        const child = update.kind === 'upsert' ? update.subagent : null;
        const id = update.kind === 'upsert' ? update.subagent.id : update.subagentId;
        pending?.set(id, child);
        const next = new Map(tools.map((tool) => [tool.id, tool]));
        if (child) next.set(id, child);
        else next.delete(id);
        this.store.setState({ tools: [...next.values()] });
        if (timeline?.id === id && child && child.status !== 'running'
          && tools.find((tool) => tool.id === id)?.status !== child.status) void this.refresh();
      },
    });
    this.release = () => {
      pending = undefined;
      unsubscribe();
      void feed.release().catch(() => undefined);
    };
  }

  openTimeline(parentId: string, id: string) {
    if (parentId !== this.store.getState().parentId) return;
    this.store.setState({ timeline: { id, items: [] } });
    void this.refresh();
    return () => {
      const current = this.store.getState();
      if (current.parentId !== parentId || current.timeline?.id !== id) return;
      this.pendingPage = undefined;
      this.store.setState({ timeline: undefined });
    };
  }

  private append(update: Chunk) {
    const { timeline } = this.store.getState();
    const cursor = timeline?.cursor;
    if (!timeline || !cursor) return;
    if (cursor.epoch !== update.epoch || update.seq > cursor.maxSeq + 1) {
      void this.refresh();
      return;
    }
    if (!cursor.empty && update.seq <= cursor.maxSeq) return;
    const item = mapTimelineItem(update.item, update.timestamp, update.epoch, update.seq, { live: true, provider: update.provider });
    const items = item ? mergeTimelineItems(timeline.items, [item], 'after', { live: true }) : timeline.items;
    this.store.setState({ timeline: { ...timeline, items, cursor: { ...cursor, maxSeq: update.seq, empty: undefined } } });
  }

  refresh = () => this.fetchPage('tail');
  loadOlder = () => this.fetchPage('before');

  private async fetchPage(direction: 'tail' | 'before') {
    const { parentId, timeline } = this.store.getState();
    if (!timeline || !parentId || !this.client) return;
    const cursor = timeline.cursor;
    if (direction === 'before' && (!cursor?.hasOlder || this.pendingPage)) return;
    const buffered: Chunk[] = [];
    this.pendingPage = buffered;
    try {
      const page = await this.client.fetchProviderSubagentTimeline(parentId, timeline.id, {
        direction, limit: 100,
        ...(direction === 'before' && cursor ? { cursor: { epoch: cursor.epoch, seq: cursor.minSeq } } : {}),
      });
      if (this.pendingPage !== buffered) return;
      if (page.error) throw new Error(page.error);
      const result = mergeTimelinePage(timeline.items, cursor, {
        ...page,
        entries: page.rows.map((row) => ({
          ...row, provider: page.provider ?? undefined,
          seqStart: row.seqStart ?? row.seq, seqEnd: row.seqEnd ?? row.seq,
        })),
      }, direction);
      this.store.setState({ timeline: { id: timeline.id, items: result.items, cursor: result.cursor } });
    } catch (error) {
      if (this.pendingPage !== buffered) return;
      if (direction === 'before') throw error;
      this.store.setState({ timeline: { ...timeline, failed: true } });
    } finally {
      if (this.pendingPage === buffered) {
        this.pendingPage = undefined;
        for (const update of buffered) this.append(update);
      }
    }
  }
}
