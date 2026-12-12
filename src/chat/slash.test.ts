import { describe, expect, it } from 'vitest';

import { commandDraft, filterSlashCommands, slashQuery, type SlashCommand } from './slash';

const commands: SlashCommand[] = [
  { name: 'compact', description: 'Compact the conversation', argumentHint: '' },
  { name: 'clear', description: 'Clear the context', argumentHint: '' },
  { name: 'review', description: 'Review the diff', argumentHint: '<path>' },
  { name: 'clear-cache', description: 'Drop caches', argumentHint: '', kind: 'skill' },
  { name: 'help', description: 'Show help', argumentHint: '' },
];

const names = (list: readonly SlashCommand[]) => list.map((command) => command.name);

describe('slashQuery', () => {
  it('returns the first word while the cursor stays inside it', () => {
    expect(slashQuery('/')).toBe('');
    expect(slashQuery('/co')).toBe('co');
    expect(slashQuery('/co', 1)).toBe('co');
    expect(slashQuery('/co', 3)).toBe('co');
  });

  it('closes once the first word is finished', () => {
    expect(slashQuery('/co arg')).toBeNull();
    expect(slashQuery('/co arg', 4)).toBeNull();
    expect(slashQuery('/compact ')).toBeNull();
    expect(slashQuery('hello /co')).toBeNull();
    expect(slashQuery('')).toBeNull();
  });
});

describe('filterSlashCommands', () => {
  it('keeps the daemon order for an empty query', () => {
    expect(names(filterSlashCommands(commands, ''))).toEqual(['compact', 'clear', 'review', 'clear-cache', 'help']);
    expect(names(filterSlashCommands(commands, '   '))).toEqual(['compact', 'clear', 'review', 'clear-cache', 'help']);
  });

  it('puts prefix matches before substring matches', () => {
    expect(names(filterSlashCommands(commands, 'clear'))).toEqual(['clear', 'clear-cache']);
    expect(names(filterSlashCommands(commands, 'c'))).toEqual(['compact', 'clear', 'clear-cache']);
  });

  it('is case-insensitive and drops non-matches', () => {
    expect(names(filterSlashCommands(commands, 'CO'))).toEqual(['compact']);
    expect(names(filterSlashCommands(commands, 'zzz'))).toEqual([]);
  });

  it('caps the list', () => {
    expect(filterSlashCommands(commands, '', 2)).toHaveLength(2);
  });
});

describe('commandDraft', () => {
  it('keeps a trailing space so the cursor lands after the command', () => {
    expect(commandDraft('compact')).toBe('/compact ');
  });
});
