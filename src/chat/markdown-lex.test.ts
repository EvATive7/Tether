import { describe, expect, it } from 'vitest';

import type { Tokens } from 'marked';
import { definitionSignature, lexIncremental, lexMarkdown, visibleBlock, visibleText, type MarkdownTokens } from './markdown-lex';

/** 只比较渲染时真正用到的两部分：类型和原文。 */
const shape = (tokens: { type: string; raw: string }[]) => tokens.map((token) => `${token.type}|${token.raw}`);

/** 固定种子，避免随机步长导致测试不稳定。 */
function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DOCS: { name: string; text: string }[] = [
  {
    name: '段落与标题',
    text: [
      '# 会话标题',
      '',
      '第一段普通文字，带 `codespan` 和 **粗体**。',
      '第二行仍在同一段里。',
      '',
      '## 二级标题',
      '',
      '另一段，末尾有个链接 [示例](https://example.com)。',
      '',
      '### 三级标题',
      '',
      '- 列表第一项',
      '- 列表第二项，稍微长一点',
      '  - 嵌套项',
      '- 列表第三项',
      '',
      '结束段落。',
      '',
    ].join('\n'),
  },
  {
    name: '代码块',
    text: [
      '先说明一下：',
      '',
      '```ts',
      'export function add(a: number, b: number) {',
      '  return a + b;',
      '}',
      '```',
      '',
      '再补一段：',
      '',
      '~~~bash',
      'npm test',
      '~~~',
      '',
      '结尾。',
      '',
    ].join('\n'),
  },
  {
    name: '流到一半的围栏',
    text: [
      '看看这段代码：',
      '',
      '```py',
      'def stream():',
      '    for chunk in chunks:',
      '        yield chunk',
      '```',
      '',
      '```json',
      '{ "still": "open" }',
    ].join('\n'),
  },
  {
    name: '表格与引用',
    text: [
      '对比一下：',
      '',
      '| 项目 | 耗时 | 备注 |',
      '| --- | ---: | :--- |',
      '| lexer | 12ms | 全量 |',
      '| merge | 3ms | 增量 |',
      '',
      '> 引用第一行',
      '> 引用第二行',
      '',
      '> 另一个引用块',
      '',
      '---',
      '',
      '收尾段落。',
      '',
    ].join('\n'),
  },
  {
    name: '缩进代码块',
    text: 'intro para\n\n    code a\n\n    code b\n\nafter',
  },
  {
    name: '缩进代码块后接段落',
    text: [
      '说明一下：',
      '',
      '    npm install',
      '    npm test',
      '',
      '结束后继续写正文，带 `code`。',
      '',
      '> 引用里的缩进代码',
      '>',
      '>     within quote',
      '',
      '    单独一段缩进代码',
      '',
      '最后一句话。',
      '',
    ].join('\n'),
  },
  {
    name: '紧凑混合',
    text: 'a\n\n- x\n- y\n\n1. one\n2. two\n\n```\ncode\n```\n\n# heading\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\n> q\n\nlast\n',
  },
];

describe('lexIncremental', () => {
  it.each(['```', '~~~'])('reuses stable blocks even with a definition inside %s', (fence) => {
    const first = lexIncremental(null, 'intro\n\n' + fence + 'md\n[ref]: https://inside.test');
    const closed = lexIncremental(first, first.text + '\n' + fence + '\n\n[text][ref]');
    expect(closed.tokens[0]).toBe(first.tokens[0]);
    expect(closed.tokens.links).toEqual({});
    const more = lexIncremental(closed, closed.text + ' more');
    expect(more.tokens[2]).toBe(closed.tokens[2]);
    expect(more.tokens).toEqual(lexMarkdown(more.text));
  });

  it('invalidates unchanged paragraph raw text on a late or updated reference', () => {
    const initial = lexIncremental(null, '[text][ref]\n\nmore\n\n');
    const linked = lexIncremental(initial, initial.text + '[ref]: https://example.com');
    const updated = lexIncremental(linked, linked.text + '/path');
    expect(initial.tokens[0]?.raw).toBe(linked.tokens[0]?.raw);
    expect(definitionSignature(linked.tokens)).not.toBe(definitionSignature(initial.tokens));
    expect(definitionSignature(linked.tokens)).not.toBe(definitionSignature(updated.tokens));
    expect(updated.tokens[0]).toMatchObject({ tokens: [{ type: 'link', href: 'https://example.com/path' }] });
    expect(updated.tokens.filter(visibleBlock).map((token) => token.type)).toEqual(['paragraph', 'paragraph']);
  });

  it('omits comments, converts breaks and preserves other HTML literally', () => {
    const blocks = lexMarkdown('<!-- hidden -->\n\n<div>safe</div>\n\nA<!-- hidden --><BR />B');
    expect(blocks.filter(visibleBlock).map((token) => visibleText([token]))).toEqual(['<div>safe</div>', 'A\nB']);
    expect(visibleText(lexMarkdown('<br>'))).toBe('\n');
  });

  it('uses rich image alt text and measures only visible table content', () => {
    const long = 'https://example.com/' + 'x'.repeat(120);
    const table = lexMarkdown('| [**short**](' + long + ') | ![a *label*](picture.png) |\n|---|---|\n| foo &amp; bar | ~~old~~ |')[0] as Tokens.Table;
    expect(table.header.map((cell) => visibleText(cell.tokens))).toEqual(['short', 'a label']);
    expect(table.rows[0]?.map((cell) => visibleText(cell.tokens))).toEqual(['foo & bar', 'old']);
    const image = lexMarkdown('![][ref]\n\n[ref]: https://example.com/image.png');
    expect(visibleText([image[0]!])).toBe('https://example.com/image.png');
  });

  it('每次增量结果都等于对当前全文的全量 lex', () => {
    for (const doc of DOCS) {
      const random = seeded(doc.text.length * 7 + 13);
      let cache: MarkdownTokens | null = null;
      let index = 0;
      // 从空文本开始，按随机步长逐步追加，模拟流式输出。
      while (index < doc.text.length) {
        index = Math.min(doc.text.length, index + 1 + Math.floor(random() * 14));
        const text = doc.text.slice(0, index);
        cache = lexIncremental(cache, text);
        expect({ doc: doc.name, text, tokens: shape(cache.tokens) })
          .toEqual({ doc: doc.name, text, tokens: shape(lexMarkdown(text)) });
      }
      // 逐字符追加更容易命中边界（围栏、表格分隔行、setext 标题、空行）
      cache = null;
      for (let step = 1; step <= doc.text.length; step += 1) {
        const text = doc.text.slice(0, step);
        cache = lexIncremental(cache, text);
        expect({ doc: doc.name, text, tokens: shape(cache.tokens) })
          .toEqual({ doc: doc.name, text, tokens: shape(lexMarkdown(text)) });
      }
    }
  });

  it('随机拼接的片段聚合成文档时也保持一致', () => {
    const random = seeded(20240521);
    const chunks = ['# 标题\n', '\n', '段落文字 ', '**加粗**', '\n\n', '- 列表项\n', '- 另一项\n', '\n', '```js\n', 'const a = 1;\n', '```\n', '\n', '| a |\n', '| - |\n', '| 1 |\n', '\n', '> 引用\n', '\n', '1. 一\n', '2. 二\n', '\n'];
    for (let round = 0; round < 6; round += 1) {
      let text = '';
      let cache: MarkdownTokens | null = null;
      for (let i = 0; i < 24; i += 1) {
        text += chunks[Math.floor(random() * chunks.length)]!;
        cache = lexIncremental(cache, text);
        expect({ text, tokens: shape(cache.tokens) }).toEqual({ text, tokens: shape(lexMarkdown(text)) });
      }
    }
  });

  it('不是前缀或出现链接定义时退回全量 lex', () => {
    const base = lexIncremental(null, '第一段\n\n第二段\n\n第三段\n\n');
    // 不是前缀（内容被重写）：必须重新 lex 整段
    const rewritten = lexIncremental(base, '完全换掉的内容\n\n第二段\n\n第三段\n\n');
    expect(shape(rewritten.tokens)).toEqual(shape(lexMarkdown(rewritten.text)));
    // 引用式链接定义：始终全量
    const withDefinition = lexIncremental(base, '第一段\n\n第二段\n\n第三段\n\n[r]: https://example.com\n\n见 [r]。\n');
    expect(shape(withDefinition.tokens)).toEqual(shape(lexMarkdown(withDefinition.text)));
    // 文本没变直接复用同一个对象
    expect(lexIncremental(base, base.text)).toBe(base);
  });
});
