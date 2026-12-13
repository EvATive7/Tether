import { describe, expect, it } from 'vitest';

import { DIFF_MAX_LINE_CHARS, DIFF_TEXT_LIMIT, DIFF_MAX_LINES, diffLines, parseNumberedDiff, parseUnifiedDiff, writeDiff } from './diff';

describe('line diff', () => {
  it('diffs an insertion, a deletion and a modification', () => {
    // Snippets have no file context or line numbers.
    expect(diffLines('a\nb\nc', 'a\nx\nc')).toMatchObject({
      added: 1,
      removed: 1,
      lines: [
        { kind: 'ctx', text: 'a' },
        { kind: 'del', text: 'b' },
        { kind: 'add', text: 'x' },
        { kind: 'ctx', text: 'c' },
      ],
    });

    expect(diffLines('a\nc', 'a\nb\nc')).toMatchObject({
      added: 1,
      removed: 0,
      lines: [{ kind: 'ctx', text: 'a' }, { kind: 'add', text: 'b' }, { kind: 'ctx', text: 'c' }],
    });

    expect(diffLines('a\nb\nc', 'a\nc')).toMatchObject({
      added: 0,
      removed: 1,
      lines: [{ kind: 'ctx', text: 'a' }, { kind: 'del', text: 'b' }, { kind: 'ctx', text: 'c' }],
    });
  });

  it('never invents line numbers for a fragment diff', () => {
    const summary = diffLines('one\ntwo', 'one\nTWO\nthree')!;
    expect(summary.lines.every((line) => line.oldNo === undefined && line.newNo === undefined)).toBe(true);
  });

  it('returns undefined when both sides are empty', () => {
    expect(diffLines('', '')).toBeUndefined();
  });

  it('treats a whole new file as additions', () => {
    expect(writeDiff('one\ntwo\nthree')).toMatchObject({
      added: 3,
      removed: 0,
      lines: [
        { kind: 'add', text: 'one', newNo: 1 },
        { kind: 'add', text: 'two', newNo: 2 },
        { kind: 'add', text: 'three', newNo: 3 },
      ],
    });
    expect(writeDiff('')).toBeUndefined();
  });

  it('truncates long diffs but keeps counting the full change', () => {
    const content = Array.from({ length: DIFF_MAX_LINES + 110 }, (_, index) => `line-${index}`).join('\n');
    const summary = writeDiff(content)!;
    expect(summary.lines).toHaveLength(DIFF_MAX_LINES);
    expect(summary.added).toBe(DIFF_MAX_LINES + 110);
    expect(summary.truncated).toBe(true);
  });

  it('caps a single overlong line and flags the diff as truncated', () => {
    const longLine = 'x'.repeat(DIFF_MAX_LINE_CHARS + 500);
    const summary = diffLines('', longLine)!;
    expect(summary.lines).toHaveLength(1);
    expect(summary.lines[0]!.text).toHaveLength(DIFF_MAX_LINE_CHARS + 1);
    expect(summary.lines[0]!.text.endsWith('…')).toBe(true);
    expect(summary.truncated).toBe(true);
  });

  it('stops at the total text budget like the tool sections do', () => {
    const row = 'y'.repeat(200);
    const content = Array.from({ length: 60 }, () => row).join('\n');
    const summary = writeDiff(content)!;
    expect(summary.added).toBe(60);
    expect(summary.truncated).toBe(true);
    const total = summary.lines.reduce((sum, line) => sum + line.text.length, 0);
    expect(total).toBeLessThanOrEqual(DIFF_TEXT_LIMIT);
    expect(summary.lines.length).toBe(Math.floor(DIFF_TEXT_LIMIT / row.length));
  });

  it('falls back to a whole-file replacement for enormous inputs', () => {
    const before = Array.from({ length: 2100 }, (_, index) => `before-${index}`).join('\n');
    const after = Array.from({ length: 2100 }, (_, index) => `after-${index}`).join('\n');
    const summary = diffLines(before, after)!;
    expect(summary.added).toBe(2100);
    expect(summary.removed).toBe(2100);
    expect(summary.lines[0]).toMatchObject({ kind: 'del', text: 'before-0' });
  });
});

describe('unified diff parsing', () => {
  it('parses hooks, line numbers and skips file headers and the no-newline marker', () => {
    const summary = parseUnifiedDiff([
      '--- a/file.ts',
      '+++ b/file.ts',
      '@@ -1,3 +1,4 @@',
      ' keep',
      '-old',
      '+new',
      '+extra',
      ' tail',
      '\\ No newline at end of file',
    ].join('\n'))!;
    expect(summary).toMatchObject({ added: 2, removed: 1 });
    expect(summary.lines).toEqual([
      { kind: 'hunk', text: '@@ -1,3 +1,4 @@' },
      { kind: 'ctx', text: 'keep', oldNo: 1, newNo: 1 },
      { kind: 'del', text: 'old', oldNo: 2 },
      { kind: 'add', text: 'new', newNo: 2 },
      { kind: 'add', text: 'extra', newNo: 3 },
      { kind: 'ctx', text: 'tail', oldNo: 3, newNo: 4 },
    ]);
  });

  it('keeps every hunk and its own numbering', () => {
    const summary = parseUnifiedDiff([
      'diff --git a/f b/f',
      '--- a/f',
      '+++ b/f',
      '@@ -1,1 +1,1 @@',
      '-one',
      '+ONE',
      '@@ -10,1 +10,2 @@',
      ' ten',
      '+eleven',
    ].join('\n'))!;
    expect(summary.lines.map((line) => line.kind)).toEqual(['hunk', 'del', 'add', 'hunk', 'ctx', 'add']);
    expect(summary.lines[4]).toMatchObject({ oldNo: 10, newNo: 10, text: 'ten' });
    expect(summary.lines[5]).toMatchObject({ newNo: 11, text: 'eleven' });
  });

  it('ends the current hunk at the next file header instead of counting it as content', () => {
    const summary = parseUnifiedDiff([
      'diff --git a/one b/one',
      '--- a/one',
      '+++ b/one',
      '@@ -1,1 +1,1 @@',
      '-one',
      '+ONE',
      'diff --git a/two b/two',
      'index 111..222',
      '--- a/two',
      '+++ b/two',
      '@@ -1,1 +1,2 @@',
      ' two',
      '+2b',
    ].join('\n'))!;
    expect(summary).toMatchObject({ added: 2, removed: 1 });
    expect(summary.lines.map((line) => `${line.kind}:${line.text}`)).toEqual([
      'hunk:@@ -1,1 +1,1 @@',
      'del:one',
      'add:ONE',
      'hunk:@@ -1,1 +1,2 @@',
      'ctx:two',
      'add:2b',
    ]);
    expect(summary.lines.some((line) => line.text.includes('a/two'))).toBe(false);
  });

  it('returns undefined when there is nothing to show', () => {
    expect(parseUnifiedDiff('')).toBeUndefined();
    expect(parseUnifiedDiff('@@ diff')).toBeUndefined();
    expect(parseUnifiedDiff('just some text')).toBeUndefined();
  });
});

describe('numbered (Pi) diff', () => {
  // Pi's generateDiffString: sign + line number padded to the widest number, a space, then the text.
  const pi = [
    '  9 before',
    '-10 old line',
    '+10 new line',
    '+11 extra line',
    ' 11 after',
    '    ...',
    ' 40 tail',
  ].join('\n');

  it('parses signs, line numbers and skipped context', () => {
    expect(parseNumberedDiff(pi)).toEqual({
      added: 2,
      removed: 1,
      lines: [
        { kind: 'ctx', text: 'before', oldNo: 9, newNo: 9 },
        { kind: 'del', text: 'old line', oldNo: 10 },
        { kind: 'add', text: 'new line', newNo: 10 },
        { kind: 'add', text: 'extra line', newNo: 11 },
        { kind: 'ctx', text: 'after', oldNo: 11, newNo: 12 },
        { kind: 'hunk', text: '…' },
        { kind: 'ctx', text: 'tail', oldNo: 40, newNo: 41 },
      ],
    });
  });

  it('is what an edit falls back to when the text is not a unified diff', () => {
    expect(parseUnifiedDiff(pi)).toBeUndefined();
  });

  it('rejects plain text and context-only input', () => {
    expect(parseNumberedDiff('just some text\nmore text')).toBeUndefined();
    expect(parseNumberedDiff(' 1 same\n 2 same')).toBeUndefined();
  });

  it('keeps counting changes past the display budget', () => {
    const many = Array.from({ length: DIFF_MAX_LINES + 10 }, (_, index) => `+${index + 1} line`).join('\n');
    const diff = parseNumberedDiff(many)!;
    expect(diff.added).toBe(DIFF_MAX_LINES + 10);
    expect(diff.lines).toHaveLength(DIFF_MAX_LINES);
    expect(diff.truncated).toBe(true);
  });
});
