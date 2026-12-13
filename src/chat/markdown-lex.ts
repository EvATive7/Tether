import { marked, type Token, type Tokens, type TokensList } from 'marked';

/** Source and block tokens from one lex pass. Streaming appends can reuse stable prefixes. */
export type MarkdownTokens = { text: string; tokens: TokensList };

/**
 * These blocks stop consuming appended input after a blank line.
 * isReusableTail excludes exceptions like lists and indented code spanning blank lines.
 */
const REUSABLE_BLOCK = new Set(['paragraph', 'heading', 'code', 'table', 'blockquote', 'hr']);

/** Only fenced code ends reliably at a blank line. Indented code may continue. */
function isReusableTail(token: Token): boolean {
  if (!REUSABLE_BLOCK.has(token.type)) return false;
  if (token.type === 'code') return (token as Tokens.Code).codeBlockStyle !== 'indented';
  return true;
}

/** A blank line allows only horizontal whitespace between newlines. */
const BLANK_LINE = /^[ \t]*\r?\n[ \t]*\r?\n/;
const BLANK_LINE_WINDOW = 64;

export function lexMarkdown(text: string): TokensList {
  return marked.lexer(text, { gfm: true });
}

/**
 * On append, reuse complete blocks followed by blank lines and lex only the suffix.
 * Fall back to full lexing whenever needed to preserve token-for-token equality.
 */
export function lexIncremental(prev: MarkdownTokens | null, text: string): MarkdownTokens {
  const full = (): MarkdownTokens => ({ text, tokens: lexMarkdown(text) });
  if (prev && prev.text === text) return prev;
  if (!prev || prev.tokens.length < 3) return full();
  if (!text.startsWith(prev.text) || Object.keys(prev.tokens.links).length) return full();
  const cut = stablePrefix(prev, text);
  if (!cut) return full();
  // Only marked knows whether a definition is real or just text inside a fence.
  const tail = lexMarkdown(text.slice(cut.length));
  if (Object.keys(tail.links).length) return full();
  const tokens = Object.assign([...prev.tokens.slice(0, cut.count), ...tail], { links: tail.links });
  return { text, tokens };
}

/** Block raw text alone cannot detect a late reference definition. */
export function definitionSignature(tokens: TokensList): string {
  return JSON.stringify(tokens.links);
}

export function htmlText(raw: string): string {
  return raw.replace(/<!--[\s\S]*?(?:-->|$)/g, '').replace(/<br\s*\/?>/gi, '\n');
}

export function visibleBlock(token: Token): boolean {
  if (token.type === 'def' || token.type === 'space') return false;
  if (token.type !== 'html') return true;
  return /<br\s*\/?>/i.test(token.raw) || htmlText(token.raw).trim().length > 0;
}

export function decodeText(text: string): string {
  return text.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
}

export function imageLabel(token: Tokens.Image): string {
  return (token.tokens?.length ? visibleText(token.tokens) : decodeText(token.text)) || token.title || token.href;
}

export function visibleText(tokens: Token[]): string {
  return tokens.map((token): string => {
    switch (token.type) {
      case 'def': return '';
      case 'html': return htmlText(token.raw);
      case 'br': return '\n';
      case 'image': return imageLabel(token as Tokens.Image);
      case 'escape':
      case 'codespan': return token.text;
      default:
        if ('tokens' in token && token.tokens) return visibleText(token.tokens);
        return decodeText('text' in token ? token.text : token.raw);
    }
  }).join('');
}

/** Find the longest reusable token prefix or return null for a full lex. */
function stablePrefix(prev: MarkdownTokens, text: string): { count: number; length: number } | null {
  let offset = 0;
  const ends: number[] = [];
  for (const token of prev.tokens) {
    offset += token.raw.length;
    ends.push(offset);
  }
  // Discard cached marked tokens if their raw values fail to reconstruct the source.
  if (offset !== prev.text.length) return null;
  // Never reuse the final token because its raw text may be incomplete.
  for (let count = prev.tokens.length - 1; count > 0; count -= 1) {
    if (!isReusableTail(prev.tokens[count - 1]!)) continue;
    const length = ends[count - 1]!;
    // Require a blank line after the cut so appends cannot change the reused block.
    if (!BLANK_LINE.test(text.slice(length, length + BLANK_LINE_WINDOW))) continue;
    return { count, length };
  }
  return null;
}
