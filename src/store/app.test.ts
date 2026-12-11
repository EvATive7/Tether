import { afterEach, describe, expect, it } from 'vitest';

import { resolveNewChatConfig, useApp } from './app';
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
