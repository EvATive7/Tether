import type { DiffLine, DiffSummary } from '@/types';

/** diff 最多保存的行数；超过就截断（UI 末尾提示“已截断”）。 */
export const DIFF_MAX_LINES = 400;
/** 单行最大字符数；压缩过的超长行截断后加省略号，避免缓存膨胀。 */
export const DIFF_MAX_LINE_CHARS = 2000;
/** diff 文本总预算，与 `TOOL_TEXT_LIMIT` 同一量级。 */
export const DIFF_TEXT_LIMIT = 8 * 1024;
/** 任一侧超过这个行数时不再逐行比较，直接整段删除 + 新增，避免卡顿。 */
export const DIFF_MAX_INPUT_LINES = 2000;
/** LCS 的 DP 单元格上限（再大就退化成整段替换）。 */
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
 * 统计 + 编号 + 截断。`added` / `removed` 按完整 diff 计数，不受截断影响。
 * `numbered` 为 false 时（只有 old / new 片段的 diff）不生成行号：片段的行号不是文件里的真实行号。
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

/** 新写入的文件：所有行都是新增，从第 1 行开始编号（整文件，行号真实）。 */
export function writeDiff(content: string): DiffSummary | undefined {
  const lines = splitLines(content);
  if (lines.length === 0) return undefined;
  // 只物化要展示的那几行，统计仍按完整长度算。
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
 * 行级 LCS：先剥掉公共前缀 / 后缀，再只在中间段上做 DP。
 * 输入太大或差异太大时退化成「整段删除 + 整段新增」，避免手机上的卡顿。
 * 只有 old / new 片段、没有文件上下文，所以不生成行号。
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
  // dp[i][j] = before[i..] 与 after[j..] 的最长公共子序列长度（从末尾往前填）。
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
 * 解析 unified diff：`@@ -a,b +c,d @@` 之前的内容（`---` / `+++` / git 头）一律跳过，
 * `\ No newline at end of file` 忽略。
 * 多文件 diff 里 hunk 中间出现 `diff --git` 或紧挨着的 `--- `/`+++ ` 时结束当前 hunk，
 * 否则文件头会被当成删除 / 新增行。
 * 没有任何内容行时返回 undefined，调用方回退到纯文本。
 */
export function parseUnifiedDiff(unified: string): DiffSummary | undefined {
  const input = unified.replace(/\r\n?/g, '\n').split('\n');
  // 末尾换行会多切出一个空串，不要当成一行空的上下文。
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
  /** 推入一行；预算或行数用尽时返回 false，调用方停止解析。 */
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
    // 下一个文件的文件头：结束当前 hunk，这两行都不算内容。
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

/** Pi / omp 的行号 diff：`+12 text`、`-12 text`、` 12 text`（行号左侧补空格），跳过的上下文是 `   ...`。 */
const NUMBERED_LINE = /^([+\- ])( *)(\d+) (.*)$/;
const NUMBERED_SKIP = /^ +\.\.\.$/;

/**
 * 解析 Pi 的显示用 diff（`generateDiffString`）：没有 `@@` 头，每行自带行号。
 * 增行带新行号、删行和上下文带旧行号；上下文的新行号按已出现的增删差推算。
 * 只要有一行不符合格式就返回 undefined，避免把普通文本误当成 diff。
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
  // 统计按完整 diff 计数；展示行受行数和字符预算限制。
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
