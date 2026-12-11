import { marked, type Token, type Tokens } from 'marked';

/** 一次 lex 的结果：原文 + 对应的块级 token，流式追加时复用已经稳定的前缀。 */
export type MarkdownTokens = { text: string; tokens: Token[] };

/** 引用式链接定义会改变全文解析，出现时一律全量 lex。 */
const LINK_DEFINITION = /^ {0,3}\[[^\]]+\]:/m;

/**
 * 可以在其后切开复用的块类型：后面跟空行时它们不会再吞掉新追加的内容。
 * 例外在 `isReusableTail` 里排除（`list` 连空行都续得上，缩进代码块同理）。
 */
const REUSABLE_BLOCK = new Set(['paragraph', 'heading', 'code', 'table', 'blockquote', 'hr']);

/** 只有围栏代码块在空行之后才真正结束：缩进代码块隔了空行仍然是同一个块。 */
function isReusableTail(token: Token): boolean {
  if (!REUSABLE_BLOCK.has(token.type)) return false;
  if (token.type === 'code') return (token as Tokens.Code).codeBlockStyle !== 'indented';
  return true;
}

/** 空行：两个换行之间只允许行内空白。 */
const BLANK_LINE = /^[ \t]*\r?\n[ \t]*\r?\n/;
const BLANK_LINE_WINDOW = 64;

export function lexMarkdown(text: string): Token[] {
  return marked.lexer(text, { gfm: true });
}

/**
 * 流式增量 lex：新文本以旧文本为前缀时，复用旧结果里「后面还跟着空行」的完整块，
 * 只对切点之后的部分重新 lex。任何不满足条件的情况都退回全量 lex，结果始终与全量 lex 逐 token 一致。
 */
export function lexIncremental(prev: MarkdownTokens | null, text: string): MarkdownTokens {
  const full = (): MarkdownTokens => ({ text, tokens: lexMarkdown(text) });
  if (prev && prev.text === text) return prev;
  if (!prev || prev.tokens.length < 3) return full();
  if (!text.startsWith(prev.text) || LINK_DEFINITION.test(text)) return full();
  const cut = stablePrefix(prev, text);
  if (!cut) return full();
  return { text, tokens: [...prev.tokens.slice(0, cut.count), ...lexMarkdown(text.slice(cut.length))] };
}

/** 找到最长的「可安全复用」的 token 前缀；找不到就返回 null（调用方全量 lex）。 */
function stablePrefix(prev: MarkdownTokens, text: string): { count: number; length: number } | null {
  let offset = 0;
  const ends: number[] = [];
  for (const token of prev.tokens) {
    offset += token.raw.length;
    ends.push(offset);
  }
  // marked 的块级 raw 拼起来就是原文；拼不上说明缓存不可信。
  if (offset !== prev.text.length) return null;
  // 最后一个 token 停在旧文本末尾，它的 raw 还是「被截断」的形态，永远不复用。
  for (let count = prev.tokens.length - 1; count > 0; count -= 1) {
    if (!isReusableTail(prev.tokens[count - 1]!)) continue;
    const length = ends[count - 1]!;
    // 切点之后必须先出现空行，被复用的这个块才不会被后续文本改写。
    if (!BLANK_LINE.test(text.slice(length, length + BLANK_LINE_WINDOW))) continue;
    return { count, length };
  }
  return null;
}
