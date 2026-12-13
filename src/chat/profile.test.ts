import { describe, expect, it } from 'vitest';

import type { AgentProfile, Provider } from '@/types';
import { applyProfile, availableProfiles } from './profile';

const provider: Provider = {
  id: 'p', name: 'Provider',
  models: [{ id: 'first', name: 'First' }, { id: 'second', name: 'Second' }],
  modes: [{ id: 'auto', name: 'Auto' }, { id: 'plan', name: 'Plan' }],
  defaultModeId: 'plan',
  thinking: [{ id: 'max', name: 'Max' }],
  thinkingByModel: { first: [], second: [{ id: 'low', name: 'Low' }, { id: 'high', name: 'High' }] },
  defaultThinkingByModel: { second: 'high' },
};
const base: AgentProfile = { id: 'review', name: 'Review', provider: 'p' };

describe('agent profiles', () => {
  it('fills the four fields together and forwards launch-only settings', () => {
    const config = { provider: 'p', modelId: 'second', modeId: 'auto', thinkingId: 'low' };
    const launch = { systemPrompt: 'Review', options: { fast: true } };
    expect(applyProfile(provider, { ...base, ...config, launch })).toEqual({ config, launch, fallback: false });
  });

  it('uses defaults without warning on omitted values, but warns for a removed model', () => {
    const config = { provider: 'p', modelId: 'first', modeId: 'plan', thinkingId: '' };
    expect(applyProfile(provider, base)).toMatchObject({ config, fallback: false });
    expect(applyProfile(provider, { ...base, modelId: 'removed' })).toMatchObject({ config, fallback: true });
  });

  it('falls back to the mode and model-specific thinking defaults', () => {
    expect(applyProfile(provider, { ...base, modelId: 'second', modeId: 'invalid', thinkingId: 'max' })).toMatchObject({
      config: { modelId: 'second', modeId: 'plan', thinkingId: 'high' }, fallback: true,
    });
    expect(applyProfile(provider, { ...base, thinkingId: 'max' })).toMatchObject({ config: { thinkingId: '' }, fallback: true });
  });

  it('filters unavailable providers and shows labels or the original model id', () => {
    const rows = availableProfiles([provider, { ...provider, id: 'empty', models: [] }], [
      base, { ...base, provider: 'empty' }, { ...base, provider: 'missing' },
      { ...base, modelId: 'second' }, { ...base, modelId: 'removed' },
    ]);
    expect(rows.map((row) => row.model)).toEqual(['First', 'Second', 'removed']);
    expect(availableProfiles([provider])).toEqual([]);
  });
});
