import { describe, expect, it } from 'vitest';

import {
  FILE_PREVIEW_MAX_BYTES,
  fileErrorCode,
  fileExtension,
  fileNameOf,
  fileViewMode,
  formatBytes,
  splitLines,
} from './format';

describe('file names', () => {
  it('reads the last segment on POSIX and Windows paths', () => {
    expect(fileNameOf('src/chat/Rows.tsx')).toBe('Rows.tsx');
    expect(fileNameOf('C:\\repo\\src\\a.ts')).toBe('a.ts');
    expect(fileNameOf('src/dir/')).toBe('dir');
    expect(fileNameOf('a.ts')).toBe('a.ts');
  });

  it('reads the extension case-insensitively', () => {
    expect(fileExtension('README.MD')).toBe('md');
    expect(fileExtension('a.tar.gz')).toBe('gz');
    expect(fileExtension('Makefile')).toBe('');
    expect(fileExtension('.env')).toBe('');
  });
});

describe('file view mode', () => {
  it('renders markdown files as markdown', () => {
    expect(fileViewMode({ kind: 'text', path: 'docs/README.md', size: 10 })).toBe('markdown');
    expect(fileViewMode({ kind: 'text', path: 'a.markdown', size: 10 })).toBe('markdown');
    expect(fileViewMode({ kind: 'text', path: 'src/a.ts', size: 10 })).toBe('text');
  });

  it('uses the reported kind for images and binaries', () => {
    expect(fileViewMode({ kind: 'image', path: 'shot.png', size: 10 })).toBe('image');
    expect(fileViewMode({ kind: 'binary', path: 'app.apk', size: 10 })).toBe('binary');
    expect(fileViewMode({ kind: 'binary', path: 'notes.md', size: 10 })).toBe('binary');
  });

  it('refuses to preview anything above the limit', () => {
    expect(fileViewMode({ kind: 'text', path: 'a.ts', size: FILE_PREVIEW_MAX_BYTES })).toBe('text');
    expect(fileViewMode({ kind: 'text', path: 'a.ts', size: FILE_PREVIEW_MAX_BYTES + 1 })).toBe('too_large');
    expect(fileViewMode({ kind: 'image', path: 'a.png', size: FILE_PREVIEW_MAX_BYTES + 1 })).toBe('too_large');
  });
});

describe('file errors', () => {
  it('maps daemon messages to stable codes', () => {
    expect(fileErrorCode('host_offline')).toBe('offline');
    expect(fileErrorCode('ENOENT: no such file or directory')).toBe('not_found');
    expect(fileErrorCode('File not found.')).toBe('not_found');
    expect(fileErrorCode('EACCES: permission denied')).toBe('permission');
    expect(fileErrorCode('File is too large to read')).toBe('too_large');
    expect(fileErrorCode('something else broke')).toBe('unknown');
  });
});

describe('text helpers', () => {
  it('splits lines and drops carriage returns', () => {
    expect(splitLines('a\r\nb\nc')).toEqual(['a', 'b', 'c']);
    expect(splitLines('a\n\nb')).toEqual(['a', '', 'b']);
    expect(splitLines('')).toEqual(['']);
  });

  it('formats byte sizes for the active locale', () => {
    expect(formatBytes(0, 'en')).toBe('0 B');
    expect(formatBytes(999, 'en')).toBe('999 B');
    expect(formatBytes(2048, 'en')).toBe('2 KB');
    expect(formatBytes(1024 * 1024 * 3, 'en')).toBe('3 MB');
    expect(formatBytes(1024 * 1024 * 2.5, 'de')).toBe('2,5 MB');
    expect(formatBytes(Number.NaN, 'en')).toBe('');
  });
});
