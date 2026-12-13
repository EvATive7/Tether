import { afterEach, describe, expect, it } from 'vitest';

import { configLabel, resolveNewChatConfig, useApp } from './app';
import type { Provider } from '@/types';

const hostId = 'host-defaults';

afterEach(() => {
  useApp.setState({ hosts: [], providersByHost: {}, hostId: '', cachedConfigByHost: {}, workspaceByHost: {}, workspaceUsedAt: {}, activeId: null, draftLaunch: undefined });
});

describe('setContext', () => {
  it('remembers each computer’s workspace and closes the active chat when switching', () => {
    const { setContext } = useApp.getState();
    setContext('first', 'w1');
    useApp.setState({ activeId: 'chat' });
    setContext('second', 'w2');
    expect(useApp.getState()).toMatchObject({
      hostId: 'second',
      workspaceByHost: { first: 'w1', second: 'w2' },
      workspaceUsedAt: { w1: expect.any(Number), w2: expect.any(Number) },
      activeId: null,
    });
  });
});

describe('resolveNewChatConfig', () => {
  it('falls back to the first thinking option for the selected first model, not a sibling model', () => {
    const provider: Provider = {
      id: 'provider',
      name: 'Provider',
      models: [{ id: 'model-first', name: 'First' }, { id: 'model-second', name: 'Second' }],
      thinking: [{ id: 'other-model-option', name: 'Other' }, { id: 'first-model-option', name: 'First' }],
      thinkingByModel: {
        'model-first': [{ id: 'first-model-option', name: 'First' }],
        'model-second': [{ id: 'other-model-option', name: 'Other' }],
      },
      modes: [{ id: 'mode', name: 'Default' }],
    };
    useApp.getState().setProviders(hostId, [provider]);

    expect(resolveNewChatConfig(hostId, {})).toEqual({
      provider: 'provider',
      modelId: 'model-first',
      thinkingId: 'first-model-option',
      modeId: 'mode',
    });
  });
});

describe('profile selection', () => {
  it('keeps explicit fields across providers and clears launch settings on replacement or provider changes', () => {
    const first: Provider = { id: 'p1', name: 'One', models: [{ id: 'one', name: 'One' }], modes: [], thinking: [] };
    const second: Provider = {
      ...first, id: 'p2', models: [...first.models, { id: 'two', name: 'Two' }],
      thinking: [{ id: 'low', name: 'Low' }, { id: 'high', name: 'High' }],
      modes: [{ id: 'auto', name: 'Auto' }, { id: 'plan', name: 'Plan' }],
    };
    useApp.setState({ hostId: 'profile-host' });
    const state = useApp.getState();
    state.setProviders('profile-host', [first, second]);
    const config = { provider: 'p2', modelId: 'two', thinkingId: 'high', modeId: 'plan' };
    const launch = { systemPrompt: 'Review changes' };
    state.setDraftConfig(config, launch);
    expect(useApp.getState().draftConfig).toEqual(config);
    expect(useApp.getState().draftLaunch).toEqual(launch);
    state.setDraftConfig(config);
    expect(useApp.getState().draftLaunch).toBeUndefined();
    state.setDraftConfig(config, launch);
    state.setDraftConfig({ provider: 'p1' });
    expect(useApp.getState().draftLaunch).toBeUndefined();
    state.setDraftConfig(config, launch);
    state.setProviders('profile-host', [first]);
    expect(useApp.getState().draftLaunch).toBeUndefined();
  });
});

describe('configLabel', () => {
  it('returns the model name and no fallback text when nothing is configured', () => {
    const provider: Provider = {
      id: 'labelled',
      name: 'Provider',
      models: [{ id: 'model', name: 'Sonnet' }],
      thinking: [],
      modes: [],
    };
    useApp.setState({ hostId: 'host-label' });
    useApp.getState().setProviders('host-label', [provider]);

    expect(configLabel({ provider: 'labelled', modelId: 'model', thinkingId: '', modeId: '' })).toBe('Sonnet');
    // Return undefined for unconfigured models so the UI can translate the placeholder.
    expect(configLabel({ provider: 'unknown', modelId: '', thinkingId: '', modeId: '' })).toBeUndefined();
  });
});
