import { describe, expect, it } from 'vitest';

import { toolPath } from './tool-path';

describe('toolPath', () => {
  it('reads the path of read / edit / write titles', () => {
    expect(toolPath({ title: { key: 'tool.title.read', params: { path: 'src/a.ts' } } })).toBe('src/a.ts');
    expect(toolPath({ title: { key: 'tool.title.edit', params: { path: 'src/b.ts' } } })).toBe('src/b.ts');
    expect(toolPath({ title: { key: 'tool.title.write', params: { path: 'src/c.ts' } } })).toBe('src/c.ts');
  });

  it('ignores other tools and raw titles', () => {
    expect(toolPath({ title: { key: 'tool.title.command', params: { command: 'ls' } } })).toBeUndefined();
    expect(toolPath({ title: { key: 'tool.title.generic' } })).toBeUndefined();
    expect(toolPath({ title: { text: 'MCP · tool' } })).toBeUndefined();
    expect(toolPath({ title: { key: 'tool.title.read', params: { path: '   ' } } })).toBeUndefined();
  });
});
