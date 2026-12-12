import { describe, expect, it } from 'vitest';

import { compactionLabel } from './compaction';
import type { ToolItem } from '@/types';

const base: Pick<ToolItem, 'status' | 'compactionTrigger' | 'compactionPreTokens'> = { status: 'done' };

describe('compaction labels', () => {
  it('prefers the loading label while compacting', () => {
    expect(compactionLabel({ ...base, status: 'running', compactionTrigger: 'auto' })).toEqual({ key: 'chat.compactionLoading' });
  });

  it('names the trigger when the daemon reports one', () => {
    expect(compactionLabel({ ...base, compactionTrigger: 'auto' })).toEqual({ key: 'chat.compactionAuto' });
    expect(compactionLabel({ ...base, compactionTrigger: 'manual' })).toEqual({ key: 'chat.compactionManual' });
  });

  it('reports the pre-compaction token count in thousands', () => {
    expect(compactionLabel({ ...base, compactionPreTokens: 95_400 })).toEqual({ key: 'chat.compactionTokens', params: { tokens: 95 } });
    expect(compactionLabel({ ...base, compactionPreTokens: 0 })).toEqual({ key: 'chat.compactionDone' });
  });

  it('falls back to the plain completed label', () => {
    expect(compactionLabel(base)).toEqual({ key: 'chat.compactionDone' });
  });
});
