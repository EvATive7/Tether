import type { DiffLine, DiffSummary } from '@/types';

/** Maximum stored diff lines before the UI shows a truncation notice. */
export const DIFF_MAX_LINES = 400;
/** Trim long minified lines with an ellipsis to bound cache size. */
export const DIFF_MAX_LINE_CHARS = 2000;
/** Total text budget comparable to TOOL_TEXT_LIMIT. */
export const DIFF_TEXT_LIMIT = 8 * 1024;
/** Replace the whole block if either side exceeds this many lines to avoid stalls. */
export const DIFF_MAX_INPUT_LINES = 2000;
/** Maximum LCS table size before falling back to whole-block replacement. */
const DIFF_MAX_CELLS = 1_000_000;

type RawLine = { kind: 'add' | 'del' | 'ctx'; text: string };

function splitLines(value: string): string[] {
  const normalized = value.replace(/\r\n?/g, '\n');
  if (!normalized) return [];
  const lines = normalized.split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  return lines;
}

function capLine(value: string): { text: string; shortened: boolean } {
  if (value.length <= DIFF_MAX_LINE_CHARS) return { text: value, shortened: false };
  return { text: `${value.slice(0, DIFF_MAX_LINE_CHARS)}…`, shortened: true };
}

/**
 * Number and truncate lines while counting additions and removals across the full diff.
 * Disable numbering for snippets since their positions would be misleading.
 */
function summarize(raw: readonly RawLine[], numbered: boolean): DiffSummary {
  let added = 0;
  let removed = 0;
  for (const line of raw) {
    if (line.kind === 'add') added += 1;
    else if (line.kind === 'del') removed += 1;
  }
  const lines: DiffLine[] = [];
  let oldNo = 1;
  let newNo = 1;
  let budget = DIFF_TEXT_LIMIT;
  let truncated = false;
  for (const line of raw) {
    const capped = capLine(line.text);
    if (capped.shortened) truncated = true;
    if (lines.length >= DIFF_MAX_LINES || capped.text.length > budget) {
      truncated = true;
      break;
    }
    budget -= capped.text.length;
    if (!numbered) {
      lines.push({ kind: line.kind, text: capped.text });
    } else if (line.kind === 'add') {
      lines.push({ kind: 'add', text: capped.text, newNo: newNo++ });
    } else if (line.kind === 'del') {
      lines.push({ kind: 'del', text: capped.text, oldNo: oldNo++ });
    } else {
      lines.push({ kind: 'ctx', text: capped.text, oldNo: oldNo++, newNo: newNo++ });
    }
  }
  return { lines, added, removed, ...(truncated ? { truncated } : {}) };
}

const asRaw = (kind: RawLine['kind'], text: string): RawLine => ({ kind, text });

/** New files contain only additions with actual line numbers starting at one. */
export function writeDiff(content: string): DiffSummary | undefined {
  const lines = splitLines(content);
  if (lines.length === 0) return undefined;
  // Materialize only visible lines but count the full length.
  const kept: RawLine[] = [];
  let budget = DIFF_TEXT_LIMIT;
  let truncated = lines.length > DIFF_MAX_LINES;
  for (const line of lines.slice(0, DIFF_MAX_LINES)) {
    const capped = capLine(line);
    if (capped.shortened) truncated = true;
    if (capped.text.length > budget) {
      truncated = true;
      break;
    }
    budget -= capped.text.length;
    kept.push(asRaw('add', capped.text));
  }
  return {
    ...summarize(kept, true),
    added: lines.length,
    removed: 0,
    ...(truncated ? { truncated } : {}),
  };
}

/**
 * Strip common prefixes and suffixes before computing the line-level LCS on the middle.
 * Replace the middle wholesale for large inputs or changes to avoid mobile stalls.
 * Omit line numbers for snippets without file context.
 */
export function diffLines(oldText: string, newText: string): DiffSummary | undefined {
  const before = splitLines(oldText);
  const after = splitLines(newText);
  if (before.length === 0 && after.length === 0) return undefined;

  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start += 1;
  let endBefore = before.length;
  let endAfter = after.length;
  while (endBefore > start && endAfter > start && before[endBefore - 1] === after[endAfter - 1]) {
    endBefore -= 1;
    endAfter -= 1;
  }
  const head = before.slice(0, start).map((line) => asRaw('ctx', line));
  const tail = before.slice(endBefore).map((line) => asRaw('ctx', line));
  const middle = diffMiddle(before.slice(start, endBefore), after.slice(start, endAfter));
  return summarize([...head, ...middle, ...tail], false);
}

function diffMiddle(before: string[], after: string[]): RawLine[] {
  if (before.length === 0) return after.map((line) => asRaw('add', line));
  if (after.length === 0) return before.map((line) => asRaw('del', line));
  if (
    before.length > DIFF_MAX_INPUT_LINES
    || after.length > DIFF_MAX_INPUT_LINES
    || before.length * after.length > DIFF_MAX_CELLS
  ) {
    return [...before.map((line) => asRaw('del', line)), ...after.map((line) => asRaw('add', line))];
  }
  const n = before.length;
  const m = after.length;
  const width = m + 1;
  // Fill backwards. dp[i][j] holds the LCS length of before[i..] and after[j..].
  const dp = new Uint32Array((n + 1) * width);
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      dp[i * width + j] = before[i] === after[j]
        ? dp[(i + 1) * width + j + 1]! + 1
        : Math.max(dp[(i + 1) * width + j]!, dp[i * width + j + 1]!);
    }
  }
  const out: RawLine[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (before[i] === after[j]) {
      out.push(asRaw('ctx', before[i]!));
      i += 1;
      j += 1;
    } else if (dp[(i + 1) * width + j]! >= dp[i * width + j + 1]!) {
      out.push(asRaw('del', before[i]!));
      i += 1;
    } else {
      out.push(asRaw('add', after[j]!));
      j += 1;
    }
  }
  while (i < n) out.push(asRaw('del', before[i++]!));
  while (j < m) out.push(asRaw('add', after[j++]!));
  return out;
}

const HUNK_HEADER = /^@@+ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

/**
 * Skip all unified diff headers before the first @@ -a,b +c,d @@ hunk.
 * Ignore missing-final-newline markers.
 * End the current hunk on diff --git or consecutive --- and +++ headers
 * to avoid counting file headers as deletions or additions.
 * Return undefined without content lines so the caller falls back to plain text.
 */
export function parseUnifiedDiff(unified: string): DiffSummary | undefined {
  const input = unified.replace(/\r\n?/g, '\n').split('\n');
  // Ignore the trailing newline's empty split result to avoid a spurious context line.
  if (input[input.length - 1] === '') input.pop();
  const lines: DiffLine[] = [];
  let added = 0;
  let removed = 0;
  let oldNo = 0;
  let newNo = 0;
  let inHunk = false;
  let contentLines = 0;
  let truncated = false;
  let budget = DIFF_TEXT_LIMIT;
  /** Append a line or return false to stop parsing at the size or line limit. */
  const push = (line: DiffLine): boolean => {
    const capped = capLine(line.text);
    if (capped.shortened) truncated = true;
    if (lines.length >= DIFF_MAX_LINES || capped.text.length > budget) {
      truncated = true;
      return false;
    }
    budget -= capped.text.length;
    lines.push({ ...line, text: capped.text });
    return true;
  };
  for (let index = 0; index < input.length; index += 1) {
    const line = input[index]!;
    if (line.startsWith('diff --git') || line.startsWith('diff -u')) {
      inHunk = false;
      continue;
    }
    if (line.startsWith('@@')) {
      inHunk = true;
      const match = HUNK_HEADER.exec(line);
      if (match) {
        oldNo = Number(match[1]);
        newNo = Number(match[2]);
      }
      if (!push({ kind: 'hunk', text: line })) break;
      continue;
    }
    if (!inHunk) continue;
    // Next file header ends the hunk. Neither line counts as content.
    if (line.startsWith('--- ') && input[index + 1]?.startsWith('+++ ')) {
      inHunk = false;
      continue;
    }
    if (line.startsWith('\\')) continue;
    if (line.startsWith('+')) {
      added += 1;
      contentLines += 1;
      if (!push({ kind: 'add', text: line.slice(1), newNo: newNo++ })) break;
      continue;
    }
    if (line.startsWith('-')) {
      removed += 1;
      contentLines += 1;
      if (!push({ kind: 'del', text: line.slice(1), oldNo: oldNo++ })) break;
      continue;
    }
    if (line.startsWith(' ') || line === '') {
      contentLines += 1;
      if (!push({ kind: 'ctx', text: line.slice(1), oldNo: oldNo++, newNo: newNo++ })) break;
    }
  }
  if (contentLines === 0) return undefined;
  return { lines, added, removed, ...(truncated ? { truncated } : {}) };
}

/** Pi / omp diffs use padded numbers (+12, -12 or space) and ellipses for omitted context. */
const NUMBERED_LINE = /^([+\- ])( *)(\d+) (.*)$/;
const NUMBERED_SKIP = /^ +\.\.\.$/;

/**
 * Parse Pi generateDiffString output with per-line numbers instead of hunk headers.
 * Additions use new numbers, deletions and context use old ones. Infer new context positions from the running delta.
 * Reject the entire input on any mismatch to avoid treating plain text as a diff.
 */
export function parseNumberedDiff(text: string): DiffSummary | undefined {
  const input = text.replace(/\r\n?/g, '\n').split('\n');
  if (input[input.length - 1] === '') input.pop();
  const raw: { line: DiffLine; counts: 'add' | 'del' | null }[] = [];
  let shift = 0;
  for (const entry of input) {
    if (NUMBERED_SKIP.test(entry)) {
      raw.push({ line: { kind: 'hunk', text: '…' }, counts: null });
      continue;
    }
    const match = NUMBERED_LINE.exec(entry);
    if (!match) return undefined;
    const [, sign, , digits, body] = match;
    const number = Number(digits);
    if (sign === '+') {
      raw.push({ line: { kind: 'add', text: body!, newNo: number }, counts: 'add' });
      shift += 1;
    } else if (sign === '-') {
      raw.push({ line: { kind: 'del', text: body!, oldNo: number }, counts: 'del' });
      shift -= 1;
    } else {
      raw.push({ line: { kind: 'ctx', text: body!, oldNo: number, newNo: number + shift }, counts: null });
    }
  }
  if (!raw.some((entry) => entry.counts)) return undefined;
  const lines: DiffLine[] = [];
  let added = 0;
  let removed = 0;
  let truncated = false;
  let full = false;
  let budget = DIFF_TEXT_LIMIT;
  // Count the full diff but limit displayed lines and characters.
  for (const { line, counts } of raw) {
    if (counts === 'add') added += 1;
    else if (counts === 'del') removed += 1;
    if (full) continue;
    const capped = capLine(line.text);
    if (capped.shortened) truncated = true;
    if (lines.length >= DIFF_MAX_LINES || capped.text.length > budget) {
      truncated = true;
      full = true;
      continue;
    }
    budget -= capped.text.length;
    lines.push({ ...line, text: capped.text });
  }
  return { lines, added, removed, ...(truncated ? { truncated } : {}) };
}
