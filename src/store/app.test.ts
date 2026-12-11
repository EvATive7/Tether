import { afterEach, describe, expect, it } from 'vitest';

import { configLabel, resolveNewChatConfig, useApp } from './app';
import type { Provider } from '@/types';

const hostId = 'host-defaults';

afterEach(() => {
  useApp.setState({ hosts: [], providersByHost: {}, hostId: '', cachedConfigByHost: {} });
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
    // 未配置时返回 undefined，由 UI 层翻译「选择模型」。
    expect(configLabel({ provider: 'unknown', modelId: '', thinkingId: '', modeId: '' })).toBeUndefined();
  });
});
