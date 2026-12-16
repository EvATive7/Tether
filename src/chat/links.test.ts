import { describe, expect, it } from 'vitest';

import { classifyLink, hostOf, isAbsolutePath, isLocalImageLink, isMarkdownImageLink, looksLikeFilePath, normalizeRelativePath, splitLineSuffix, toRequestPath } from './links';

describe('classifyLink', () => {
  it('classifies web links and keeps the host with its port', () => {
    expect(classifyLink('https://example.com/a/b?c=1#d')).toMatchObject({ kind: 'web', host: 'example.com' });
    expect(classifyLink('http://localhost:8080/x')).toMatchObject({ kind: 'web', host: 'localhost:8080' });
    expect(classifyLink('  https://example.com  ')).toMatchObject({ kind: 'web', href: 'https://example.com' });
  });

  it('keeps IDN hosts as written instead of punycode', () => {
    expect(classifyLink('https://例え.テスト:8443/パス')).toMatchObject({ kind: 'web', host: '例え.テスト:8443' });
    expect(hostOf('https://user:pw@例え.テスト:8443/a')).toBe('例え.テスト:8443');
  });

  it('classifies mailto and strips the address for the host', () => {
    expect(classifyLink('mailto:someone@example.com')).toMatchObject({ kind: 'mail', host: 'example.com' });
    expect(classifyLink('mailto:someone@example.com?subject=hi')).toMatchObject({ kind: 'mail', host: 'example.com' });
  });

  it('blocks every other scheme', () => {
    expect(classifyLink('javascript:alert(1)')).toMatchObject({ kind: 'blocked', scheme: 'javascript' });
    expect(classifyLink('file:///etc/passwd')).toMatchObject({ kind: 'file', path: '/etc/passwd' });
    expect(classifyLink('file:///C:/Users/a/b.md')).toMatchObject({ kind: 'file', path: 'C:/Users/a/b.md' });
    expect(classifyLink('file://localhost/home/a')).toMatchObject({ kind: 'file', path: '/home/a' });
    expect(classifyLink('file:///home/a#L12')).toMatchObject({ kind: 'file', path: '/home/a', line: 12 });
    expect(classifyLink('file:///home/a:12')).toMatchObject({ kind: 'file', path: '/home/a', line: 12 });
    expect(classifyLink('file:///home/my%20file/%E4%B8%AD%E6%96%87.png')).toMatchObject({ kind: 'file', path: '/home/my file/中文.png' });
    expect(classifyLink('file://otherhost/x')).toMatchObject({ kind: 'blocked', scheme: 'file' });
    expect(classifyLink('intent://scan/#Intent;scheme=zxing;end')).toMatchObject({ kind: 'blocked', scheme: 'intent' });
    expect(classifyLink('data:text/html,<b>x</b>')).toMatchObject({ kind: 'blocked', scheme: 'data' });
    expect(classifyLink('vbscript:msgbox(1)')).toMatchObject({ kind: 'blocked' });
  });

  it('treats scheme-less paths as files and parses the line number', () => {
    expect(classifyLink('src/a.ts:42')).toMatchObject({ kind: 'file', path: 'src/a.ts', line: 42 });
    expect(classifyLink('./a.md#L7')).toMatchObject({ kind: 'file', path: './a.md', line: 7 });
    expect(classifyLink('a.ts#L3-L9')).toMatchObject({ kind: 'file', path: 'a.ts', line: 3 });
    expect(classifyLink('src/a.ts')).toMatchObject({ kind: 'file', path: 'src/a.ts' });
    expect(classifyLink('src/a.ts').line).toBeUndefined();
    expect(classifyLink('C:\\repo\\src\\a.ts')).toMatchObject({ kind: 'file', path: 'C:\\repo\\src\\a.ts' });
  });

  it('decodes encoded and spaced paths', () => {
    expect(classifyLink('./my%20file.md')).toMatchObject({ kind: 'file', path: './my file.md' });
    expect(classifyLink('./my file.md')).toMatchObject({ kind: 'file', path: './my file.md' });
    expect(classifyLink('src/%E4%B8%AD%E6%96%87.ts:12')).toMatchObject({ kind: 'file', path: 'src/中文.ts', line: 12 });
    // Invalid percent escapes must never throw.
    expect(classifyLink('100%.ts')).toMatchObject({ kind: 'file', path: '100%.ts' });
  });
});

describe('isMarkdownImageLink', () => {
  it('accepts remote HTTP(S) and local image links but rejects other schemes and files', () => {
    expect(isMarkdownImageLink('https://example.com/image')).toBe(true);
    expect(isMarkdownImageLink('http://example.com/image')).toBe(true);
    expect(isMarkdownImageLink('file:///home/me/image.png')).toBe(true);
    expect(isMarkdownImageLink('javascript:alert(1)')).toBe(false);
    expect(isMarkdownImageLink('data:image/png;base64,abc')).toBe(false);
    expect(isMarkdownImageLink('https://example.com/readme.md')).toBe(true);
    expect(isMarkdownImageLink('file:///home/me/readme.md')).toBe(false);
  });
});

describe('isLocalImageLink', () => {
  it('accepts supported local image paths only', () => {
    expect(isLocalImageLink('file:///home/me/image.png')).toBe(true);
    expect(isLocalImageLink('/home/me/图像.JPEG')).toBe(true);
    expect(isLocalImageLink('images/photo.webp')).toBe(true);
    expect(isLocalImageLink('https://example.com/image.png')).toBe(false);
    expect(isLocalImageLink('file://otherhost/image.png')).toBe(false);
    expect(isLocalImageLink('file:///home/me/readme.md')).toBe(false);
  });
});

describe('splitLineSuffix', () => {
  it('only strips real line suffixes', () => {
    expect(splitLineSuffix('a.ts:12')).toEqual({ path: 'a.ts', line: 12 });
    expect(splitLineSuffix('a.ts:12:7')).toEqual({ path: 'a.ts', line: 12 });
    expect(splitLineSuffix('a.ts#L1-L2')).toEqual({ path: 'a.ts', line: 1 });
    expect(splitLineSuffix('C:\\tmp\\a.ts')).toEqual({ path: 'C:\\tmp\\a.ts' });
    expect(splitLineSuffix('a.ts:0')).toEqual({ path: 'a.ts:0' });
    expect(splitLineSuffix('a.ts:')).toEqual({ path: 'a.ts:' });
  });
});

describe('looksLikeFilePath', () => {
  const positive = [
    'src/a.ts',
    './README.md',
    'README.md',
    'src/a.ts:42',
    'app.json',
    'C:\\repo\\a.ts',
    '/etc/hosts.conf',
    'a/b',
    'lib/index.js',
  ];
  const negative = [
    'foo()',
    'a.b',
    'npm install',
    '--flag',
    'const x = 1',
    'https://example.com/a.ts',
    'hello world',
    'a.ts)',
    '42',
    'src/',
  ];

  it('accepts path-like inline code', () => {
    for (const sample of positive) expect(looksLikeFilePath(sample), sample).toBe(true);
  });

  it('rejects everything else', () => {
    for (const sample of negative) expect(looksLikeFilePath(sample), sample).toBe(false);
  });
});

describe('path normalization', () => {
  it('detects absolute paths on every platform', () => {
    expect(isAbsolutePath('/etc/hosts')).toBe(true);
    expect(isAbsolutePath('C:\\repo\\a.ts')).toBe(true);
    expect(isAbsolutePath('C:/repo/a.ts')).toBe(true);
    expect(isAbsolutePath('src/a.ts')).toBe(false);
    expect(isAbsolutePath('./a.ts')).toBe(false);
  });

  it('collapses dot segments and keeps escaping ones intact', () => {
    expect(normalizeRelativePath('./src/../a.ts')).toBe('a.ts');
    expect(normalizeRelativePath('src//a.ts')).toBe('src/a.ts');
    expect(normalizeRelativePath('src\\a.ts')).toBe('src/a.ts');
    expect(normalizeRelativePath('../outside.ts')).toBe('../outside.ts');
    expect(normalizeRelativePath('..')).toBe('..');
  });

  it('turns absolute paths inside cwd into relative ones', () => {
    expect(toRequestPath('/home/me/repo', '/home/me/repo/src/a.ts')).toBe('src/a.ts');
    expect(toRequestPath('/home/me/repo/', '/home/me/repo/a.ts')).toBe('a.ts');
    expect(toRequestPath('/home/me/repo', 'src/a.ts')).toBe('src/a.ts');
    expect(toRequestPath('/home/me/repo', './src/a.ts')).toBe('src/a.ts');
    expect(toRequestPath('/home/me/repo', '/home/me/repo/../secret.ts')).toBe('../secret.ts');
    expect(toRequestPath('/home/me/repo', '/etc/passwd')).toBe('/etc/passwd');
  });

  it('handles Windows drive paths and separators', () => {
    expect(toRequestPath('C:\\repo', 'C:\\repo\\src\\a.ts')).toBe('src/a.ts');
    expect(toRequestPath('C:\\repo', 'c:/repo/src/a.ts')).toBe('src/a.ts');
    expect(toRequestPath('C:\\repo', 'C:\\other\\a.ts')).toBe('C:\\other\\a.ts');
    expect(toRequestPath('C:\\repo', 'src\\a.ts')).toBe('src/a.ts');
    expect(toRequestPath('C:\\', 'C:\\repo\\a.ts')).toBe('repo/a.ts');
  });
});
