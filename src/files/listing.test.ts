import { describe, expect, it } from 'vitest';

import { breadcrumbs, DIRECTORY_ROOT, filterEntries, isDirectoryRoot, joinDirectory, naturalCompare, parentDirectory, sortEntries, type FileEntry } from './listing';

const entry = (name: string, kind: FileEntry['kind'] = 'file'): FileEntry => ({
  name,
  path: `dir/${name}`,
  kind,
  size: 10,
  modifiedAt: '2026-05-01T12:00:00Z',
});

const names = (entries: readonly FileEntry[]) => entries.map((item) => item.name);

describe('directory sorting', () => {
  it('puts directories first and sorts each group naturally', () => {
    const sorted = sortEntries([
      entry('a10.ts'),
      entry('zdir', 'directory'),
      entry('a2.ts'),
      entry('adir', 'directory'),
      entry('b.ts'),
    ]);
    expect(names(sorted)).toEqual(['adir', 'zdir', 'a2.ts', 'a10.ts', 'b.ts']);
  });

  it('compares numbers by value', () => {
    expect(naturalCompare('a2', 'a10')).toBeLessThan(0);
    expect(naturalCompare('v0.10.0', 'v0.9.0')).toBeGreaterThan(0);
    expect(naturalCompare('file2', 'file2')).toBe(0);
  });

  it('compares case-insensitively with the uppercase form first', () => {
    expect(names(sortEntries([entry('b'), entry('a'), entry('A')]))).toEqual(['A', 'a', 'b']);
    expect(naturalCompare('Alpha', 'beta')).toBeLessThan(0);
  });

  it('does not mutate the input', () => {
    const input = [entry('b'), entry('a')];
    sortEntries(input);
    expect(names(input)).toEqual(['b', 'a']);
  });
});

describe('directory filtering', () => {
  it('matches the current directory by substring, ignoring case', () => {
    const entries = [entry('README.md'), entry('index.ts'), entry('Rows.tsx')];
    expect(names(filterEntries(entries, 'read'))).toEqual(['README.md']);
    expect(names(filterEntries(entries, 'rows'))).toEqual(['Rows.tsx']);
    expect(names(filterEntries(entries, '  ts  '))).toEqual(['index.ts', 'Rows.tsx']);
  });

  it('returns everything for an empty query without sharing the array', () => {
    const entries = [entry('a')];
    const filtered = filterEntries(entries, '   ');
    expect(names(filtered)).toEqual(['a']);
    expect(filtered).not.toBe(entries);
  });
});

describe('directory paths', () => {
  it('walks up one level and stops at the root', () => {
    expect(parentDirectory('src/chat')).toBe('src');
    expect(parentDirectory('src')).toBe(DIRECTORY_ROOT);
    expect(parentDirectory(DIRECTORY_ROOT)).toBe(DIRECTORY_ROOT);
    expect(isDirectoryRoot(DIRECTORY_ROOT)).toBe(true);
    expect(isDirectoryRoot('src')).toBe(false);
  });

  it('splits breadcrumbs for POSIX and Windows paths', () => {
    expect(breadcrumbs(DIRECTORY_ROOT)).toEqual([{ name: DIRECTORY_ROOT, path: DIRECTORY_ROOT }]);
    expect(breadcrumbs('src/chat')).toEqual([
      { name: DIRECTORY_ROOT, path: DIRECTORY_ROOT },
      { name: 'src', path: 'src' },
      { name: 'chat', path: 'src/chat' },
    ]);
    expect(breadcrumbs('src\\chat\\ui')).toEqual([
      { name: DIRECTORY_ROOT, path: DIRECTORY_ROOT },
      { name: 'src', path: 'src' },
      { name: 'chat', path: 'src/chat' },
      { name: 'ui', path: 'src/chat/ui' },
    ]);
  });

  it('joins child directories from the root or a nested directory', () => {
    expect(joinDirectory(DIRECTORY_ROOT, 'src')).toBe('src');
    expect(joinDirectory('src', 'chat')).toBe('src/chat');
    expect(joinDirectory('src\\chat', 'ui')).toBe('src/chat/ui');
  });
});
