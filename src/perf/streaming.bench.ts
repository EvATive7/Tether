import { describe, test } from 'vitest';

import { lexIncremental, lexMarkdown, type MarkdownTokens } from '../chat/markdown-lex';
import { mergeTimelineItems } from '../paseo/mappers';
import type { TimelineItem } from '../types';

// ── 1. live chunk merge: one call per chunk vs one call per 8 chunks ──

const CHUNKS = 200;
const BATCH = 8;

function buildTimeline(): TimelineItem[] {
  const items: TimelineItem[] = [];
  for (let i = 0; i < 300; i += 1) {
    const createdAt = 1_700_000_000_000 + i * 1000;
    const seqRange = { epoch: 'epoch-1', start: i, end: i };
    if (i % 3 === 0) {
      items.push({ kind: 'user', id: `user-${i}`, createdAt, text: `Question ${i}`, seqRange });
    } else if (i % 3 === 1) {
      items.push({
        kind: 'assistant',
        id: `assistant-${i}`,
        createdAt,
        text: `Answer ${i}: a reasonably long explanation.\n\n- first point\n- second point`,
        streaming: false,
        seqRange,
      });
    } else {
      items.push({
        kind: 'tool',
        id: `tool-${i}`,
        createdAt,
        tool: 'shell',
        title: { text: 'npm test' },
        status: 'done',
        seqRange,
      });
    }
  }
  return items;
}

const TIMELINE = buildTimeline();
const LIVE_CHUNKS: TimelineItem[] = Array.from({ length: CHUNKS }, (_, i) => ({
  kind: 'assistant' as const,
  id: 'live-message',
  createdAt: 1_700_000_400_000 + i,
  messageId: 'live-message',
  text: `Chunk ${i} of the streamed answer.`,
  streaming: true,
  seqRange: { epoch: 'epoch-1', start: 1000 + i, end: 1000 + i },
}));
const BATCHED_CHUNKS: TimelineItem[][] = Array.from({ length: CHUNKS / BATCH }, (_, batch) =>
  LIVE_CHUNKS.slice(batch * BATCH, batch * BATCH + BATCH));

describe('live timeline merge', () => {
  test(`${CHUNKS} chunks merged into a 300-row timeline`, async ({ bench }) => {
    const perChunk = bench('one merge per chunk', () => {
      let items = TIMELINE;
      for (const chunk of LIVE_CHUNKS) items = mergeTimelineItems(items, [chunk], 'after', { live: true });
      return items.length;
    });
    const perBatch = bench(`one merge per ${BATCH} chunks`, () => {
      let items = TIMELINE;
      for (const batch of BATCHED_CHUNKS) items = mergeTimelineItems(items, batch, 'after', { live: true });
      return items.length;
    });
    await bench.compare(perChunk, perBatch);
  });
});

// ── 2. markdown streaming lex: full re-lex vs incremental ─────────────

const SECTION = [
  '## Streaming rendering',
  '',
  'Tether splits markdown into blocks while a reply streams, so only the last block keeps changing.',
  'This paragraph has `inline code`, **bold**, *italic* and a [link](https://example.com).',
  '',
  '1. First step: find the incremental lex boundary',
  '2. Second step: re-lex only the tail',
  '3. Third step: prepend the stable prefix',
  '',
  '```ts',
  'export function lexIncremental(prev: MarkdownTokens | null, text: string) {',
  '  const cut = stablePrefix(prev, text);',
  '  return cut ? [...prev.tokens.slice(0, cut.count), ...lexMarkdown(text.slice(cut.length))] : lexMarkdown(text);',
  '}',
  '```',
  '',
  '| step | cost | note |',
  '| --- | --- | --- |',
  '| full lex | slower every frame | re-parses the whole reply |',
  '| incremental lex | tail only | reuses the prefix |',
  '',
  '> Blockquote: once a prefix is stable, appended text can never rewrite it.',
  '',
  '- paragraph',
  '- list',
  '  - nested',
  '',
].join('\n');

const DOC = SECTION.repeat(10);
const STEPS = 400;
const STEP_TEXT: string[] = Array.from({ length: STEPS }, (_, i) =>
  DOC.slice(0, Math.round(((i + 1) / STEPS) * DOC.length)));

describe('markdown streaming lex', () => {
  test(`${Math.round(DOC.length / 1024)}KB document streamed in ${STEPS} steps`, async ({ bench }) => {
    const full = bench('full lex per step', () => {
      let total = 0;
      for (const text of STEP_TEXT) total += lexMarkdown(text).length;
      return total;
    });
    const incremental = bench('incremental lex per step', () => {
      let cache: MarkdownTokens | null = null;
      let total = 0;
      for (const text of STEP_TEXT) {
        cache = lexIncremental(cache, text);
        total += cache.tokens.length;
      }
      return total;
    });
    await bench.compare(full, incremental);
  });
});
