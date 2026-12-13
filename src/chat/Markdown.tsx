import { useRecyclingState } from '@shopify/flash-list';
import * as Clipboard from 'expo-clipboard';
import Check from 'lucide-react-native/icons/check';
import Copy from 'lucide-react-native/icons/copy';
import TextSelect from 'lucide-react-native/icons/text-select';
import TextWrap from 'lucide-react-native/icons/wrap-text';
import { type Token, type Tokens, type TokensList } from 'marked';
import { memo, type ReactNode, useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { ScrollView } from 'react-native-gesture-handler';

import { type Palette, font, radius, type, useTheme } from '@/theme';
import { haptic } from '@/ui/haptics';
import { Tap } from '@/ui/Tap';
import { toast } from '@/ui/Toast';
import { openLink } from './LinkSheet';
import { looksLikeFilePath } from './links';
import { openSelectTextDraft } from './select-text';
import {
  decodeText, definitionSignature, htmlText, imageLabel, lexIncremental, lexMarkdown, visibleBlock, visibleText,
  type MarkdownTokens,
} from './markdown-lex';
import { useCellAction } from './use-cell-action';

type Props = { text: string; color?: string; size?: 'body' | 'small'; streaming?: boolean; streamKey?: string };

/**
 * Cache streaming lex results by item ID at module scope. React Compiler forbids ref access during render.
 * Keep only recent entries to bound memory in long sessions.
 */
const streamingLex = new Map<string, MarkdownTokens>();
const MAX_STREAMING_LEX = 8;

function lexStreaming(key: string, text: string): TokensList {
  const next = lexIncremental(streamingLex.get(key) ?? null, text);
  streamingLex.delete(key);
  streamingLex.set(key, next);
  while (streamingLex.size > MAX_STREAMING_LEX) {
    const oldest = streamingLex.keys().next().value;
    if (oldest === undefined) break;
    streamingLex.delete(oldest);
  }
  return next.tokens;
}

/** Memoize blocks so streaming only rerenders the changing tail. */
export function Markdown({ text, color, size = 'body', streaming = false, streamKey }: Props) {
  const { c } = useTheme();
  // Reuse stable prefixes while streaming. Lex the full final or static text for accuracy.
  const tokens = useMemo(
    () => (streaming && streamKey ? lexStreaming(streamKey, text) : lexMarkdown(text)),
    [streaming, streamKey, text],
  );
  const definitions = definitionSignature(tokens);
  const blocks = tokens.filter(visibleBlock);
  return (
    <View style={styles.root}>
      {blocks.map((t, i) => (
        <Block key={i} token={t} definitions={definitions} c={c} color={color ?? c.text} size={size} first={i === 0} blockKey={`${streamKey ?? 'md'}:${i}`} />
      ))}
    </View>
  );
}

type BlockProps = {
  token: Token;
  definitions: string;
  c: Palette;
  color: string;
  size: 'body' | 'small';
  first?: boolean;
  /** Key local wrap state by item ID and block index to reset it per block. */
  blockKey: string;
};

const Block = memo(
  function Block({ token, definitions, c, color, size, first, blockKey }: BlockProps) {
    const base = size === 'body' ? type.body : type.bodySmall;
    switch (token.type) {
      case 'def':
        return null;
      case 'html':
      case 'image':
        return <Text selectable selectionColor={c.selection} style={[base, { color }]}>{inline([token], c)}</Text>;
      case 'paragraph':
      case 'text': {
        const t = token as Tokens.Paragraph;
        return (
          <Text selectable selectionColor={c.selection} style={[base, { color }]}>
            {inline(t.tokens ?? [{ type: 'text', raw: t.text, text: t.text } as Token], c)}
          </Text>
        );
      }
      case 'heading': {
        const t = token as Tokens.Heading;
        const st = t.depth === 1 ? type.h1 : t.depth === 2 ? type.h2 : type.h3;
        return (
          <Text selectable selectionColor={c.selection} style={[st, { color, fontWeight: '600', marginTop: first ? 0 : 6 }]}>
            {inline(t.tokens, c)}
          </Text>
        );
      }
      case 'code': {
        const t = token as Tokens.Code;
        return <CodeBlock code={t.text} lang={t.lang} c={c} blockKey={blockKey} />;
      }
      case 'list': {
        const t = token as Tokens.List;
        const start = typeof t.start === 'number' ? t.start : 1;
        return (
          <View style={styles.list}>
            {t.items.map((item, i) => (
              <View key={i} style={styles.li}>
                <Text style={[base, styles.bullet, { color: t.ordered ? c.textSecondary : c.textTertiary }]}>
                  {item.task ? (item.checked ? '☑' : '☐') : t.ordered ? `${start + i}.` : '•'}
                </Text>
                <View style={styles.liBody}>
                  {item.tokens
                    .filter(visibleBlock)
                    .map((x, j) => (
                      <Block key={j} token={x} definitions={definitions} c={c} color={color} size={size} blockKey={`${blockKey}:l${i}:${j}`} />
                    ))}
                </View>
              </View>
            ))}
          </View>
        );
      }
      case 'blockquote': {
        const t = token as Tokens.Blockquote;
        return (
          <View style={[styles.quote, { borderLeftColor: c.borderStrong }]}>
            {t.tokens
              .filter(visibleBlock)
              .map((x, j) => (
                <Block key={j} token={x} definitions={definitions} c={c} color={c.textSecondary} size={size} blockKey={`${blockKey}:q${j}`} />
              ))}
          </View>
        );
      }
      case 'hr':
        return <View style={[styles.hr, { backgroundColor: c.border }]} />;
      case 'table':
        return <Table token={token as Tokens.Table} c={c} color={color} />;
      default:
        return (
          <Text selectable selectionColor={c.selection} style={[base, { color }]}>
            {token.raw.trim()}
          </Text>
        );
    }
  },
  (a, b) => a.token.type === b.token.type && a.token.raw === b.token.raw && a.definitions === b.definitions
    && a.c === b.c && a.color === b.color && a.size === b.size && a.first === b.first
    && a.blockKey === b.blockKey,
);

function inline(tokens: Token[], c: Palette): ReactNode[] {
  return tokens.map((t, i) => {
    switch (t.type) {
      case 'strong':
        return (
          <Text key={i} style={{ fontWeight: '600' }}>
            {inline((t as Tokens.Strong).tokens, c)}
          </Text>
        );
      case 'em':
        return (
          <Text key={i} style={{ fontStyle: 'italic' }}>
            {inline((t as Tokens.Em).tokens, c)}
          </Text>
        );
      case 'del':
        return (
          <Text key={i} style={{ textDecorationLine: 'line-through' }}>
            {inline((t as Tokens.Del).tokens, c)}
          </Text>
        );
      case 'codespan': {
        const text = (t as Tokens.Codespan).text;
        // Make path-like inline code tappable and leave the rest as text.
        if (looksLikeFilePath(text)) {
          return (
            <Text
              key={i}
              onPress={() => openLink(text)}
              style={[styles.codespan, styles.pathCodespan, { backgroundColor: c.elevated, color: c.accent }]}
            >
              {` ${text} `}
            </Text>
          );
        }
        return (
          <Text key={i} style={[styles.codespan, { backgroundColor: c.elevated, color: c.text }]}>
            {` ${text} `}
          </Text>
        );
      }
      case 'def':
        return null;
      case 'html':
        return htmlText(t.raw);
      case 'image': {
        const image = t as Tokens.Image;
        const label = imageLabel(image);
        return image.href ? (
          <Text key={i} style={{ color: c.accent }} onPress={() => openLink(image.href)}>{label}</Text>
        ) : label;
      }
      case 'link': {
        const l = t as Tokens.Link;
        return (
          <Text key={i} style={{ color: c.accent }} onPress={() => openLink(l.href)}>
            {inline(l.tokens, c)}
          </Text>
        );
      }
      case 'br':
        return '\n';
      case 'text': {
        const tt = t as Tokens.Text;
        return tt.tokens ? <Text key={i}>{inline(tt.tokens, c)}</Text> : decodeText(tt.text);
      }
      case 'escape':
        return (t as Tokens.Escape).text;
      default:
        return t.raw;
    }
  });
}

function CodeBlock({ code, lang, c, blockKey }: { code: string; lang?: string; c: Palette; blockKey: string }) {
  const { t } = useTranslation();
  const { active: copied, run } = useCellAction(blockKey);
  const [wrap, setWrap] = useRecyclingState(true, [blockKey]);
  return (
    <View style={[styles.code, { backgroundColor: c.codeBg, borderColor: c.border }]}>
      <View style={styles.codeHead}>
        <Text style={[type.micro, { color: c.textTertiary }]}>{lang || t('markdown.codeFallback')}</Text>
        <View style={styles.codeActions}>
          <Tap
            onPress={() => setWrap((value) => !value)}
            hitSlop={12}
            accessibilityLabel={wrap ? t('markdown.noWrap') : t('markdown.wrap')}
          >
            <TextWrap size={15} color={wrap ? c.textSecondary : c.textTertiary} />
          </Tap>
          <Tap
            onPress={() => openSelectTextDraft({ text: code, mono: true })}
            hitSlop={12}
            accessibilityLabel={t('markdown.selectCode')}
          >
            <TextSelect size={15} color={c.textTertiary} />
          </Tap>
          <Tap
            onPress={() => void run('copy', () => Clipboard.setStringAsync(code), () => toast(t('common.copyFailed')), () => {
              haptic.confirm();
              toast(t('markdown.copiedCode'));
            })}
            hitSlop={12}
            accessibilityLabel={t('markdown.copyCode')}
          >
            {copied ? <Check size={15} color={c.success} /> : <Copy size={15} color={c.textTertiary} />}
          </Tap>
        </View>
      </View>
      {wrap ? (
        // Wrap by default. Horizontal ScrollViews can break selection or clip highlights on Android.
        <View style={styles.codeBody}>
          <Text selectable selectionColor={c.codeSelection} style={[type.code, { color: c.text, fontFamily: font.mono }]}>
            {code}
          </Text>
        </View>
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.codeBody}>
          <Text selectable selectionColor={c.codeSelection} style={[type.code, { color: c.text, fontFamily: font.mono }]}>
            {code}
          </Text>
        </ScrollView>
      )}
    </View>
  );
}

function charWidth(ch: string) {
  const cp = ch.codePointAt(0) ?? 0;
  // Skip zero-width characters and emoji variation selectors such as U+FE0F.
  if ((cp >= 0xfe00 && cp <= 0xfe0f) || cp === 0x200d) return 0;
  if (cp === 0x20) return 4.5;
  if (cp > 0x2e80 || (cp >= 0x2600 && cp <= 0x27bf)) return 15;
  return 8.5;
}

function Table({ token, c, color }: { token: Tokens.Table; c: Palette; color: string }) {
  // Estimate widths from the longest cell in each column to align rows.
  const widths = token.header.map((h, col) => {
    const cells = [h, ...token.rows.map((r) => r[col])].flatMap((cell) => visibleText(cell?.tokens ?? []).split('\n'));
    const w = Math.max(...cells.map((t) => [...t].reduce((n, ch) => n + charWidth(ch), 0)));
    return Math.min(260, Math.max(60, Math.ceil(w) + 24 + 4));
  });
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false}>
      <View style={[styles.table, { borderColor: c.border }]}>
        <View style={[styles.tr, { backgroundColor: c.elevated }]}>
          {token.header.map((h, i) => (
            <Text key={i} selectable selectionColor={c.selection} style={[styles.td, type.bodySmall, { width: widths[i], color, fontWeight: '600' }]}>
              {inline(h.tokens, c)}
            </Text>
          ))}
        </View>
        {token.rows.map((row, r) => (
          <View key={r} style={[styles.tr, { borderTopColor: c.border, borderTopWidth: StyleSheet.hairlineWidth }]}>
            {row.map((cell, i) => (
              <Text key={i} selectable selectionColor={c.selection} style={[styles.td, type.bodySmall, { width: widths[i], color }]}>
                {inline(cell.tokens, c)}
              </Text>
            ))}
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { gap: 12 },
  list: { gap: 4 },
  li: { flexDirection: 'row' },
  bullet: { minWidth: 16, paddingRight: 6 },
  liBody: { flex: 1, gap: 6 },
  quote: { borderLeftWidth: 3, paddingLeft: 12, gap: 8 },
  hr: { height: StyleSheet.hairlineWidth, marginVertical: 4 },
  codespan: { fontFamily: font.mono, fontSize: 14 },
  pathCodespan: { textDecorationLine: 'underline' },
  code: { borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  codeHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingTop: 8,
  },
  codeActions: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  codeBody: { paddingHorizontal: 12, paddingTop: 6, paddingBottom: 12 },
  table: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.sm, overflow: 'hidden' },
  tr: { flexDirection: 'row' },
  td: { paddingHorizontal: 12, paddingVertical: 8 },
});
