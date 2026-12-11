import { describe, expect, it } from 'vitest';

import type { Conversation, Workspace } from '@/types';
import { sortWorkspacesForHost } from './workspace-sort';

function ws(id: string, name: string, hostId = 'h1'): Workspace {
  return { id, hostId, name, path: `/repo/${name}` };
}

function conv(id: string, workspaceId: string, updatedAt: number, hostId = 'h1'): Conversation {
  return {
    id,
    hostId,
    workspaceId,
    title: id,
    config: { provider: 'claude', modelId: 'm', thinkingId: '', modeId: '' },
    updatedAt,
    status: 'idle',
    items: [],
  };
}

describe('sortWorkspacesForHost', () => {
  it('orders workspaces by max of local usedAt and latest conversation updatedAt descending', () => {
    const workspaces = [ws('w1', 'alpha'), ws('w2', 'beta'), ws('w3', 'gamma'), ws('other', 'other', 'h2')];
    const conversations = {
      c1: conv('c1', 'w1', 100),
      c2: conv('c2', 'w2', 500),
      c3: conv('c3', 'w2', 200),
    };
    const usedAt = { w3: 800, w1: 300 };

    const result = sortWorkspacesForHost(workspaces, 'h1', conversations, usedAt);
    expect(result.map((item) => item.id)).toEqual(['w3', 'w2', 'w1']);
  });

  it('places preferred workspace first and sorts remaining unused workspaces by name', () => {
    const workspaces = [ws('w1', 'zeta'), ws('w2', 'alpha'), ws('w3', 'mid')];
    const result = sortWorkspacesForHost(workspaces, 'h1', {}, {}, 'w1');
    expect(result.map((item) => item.id)).toEqual(['w1', 'w2', 'w3']);
  });
});
