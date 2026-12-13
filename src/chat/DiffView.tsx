import { useTranslation } from 'react-i18next';
import { ScrollView } from 'react-native-gesture-handler';
import { StyleSheet, Text, View } from 'react-native';

import { font, radius, type, useTheme } from '@/theme';
import type { DiffSummary } from '@/types';

/**
 * Line diff for edit and write tools. Tint additions green and deletions red, and dim hunk headers.
 * Prefer new line numbers on the left and scroll long lines horizontally together.
 */
export function DiffView({ diff }: { diff: DiffSummary }) {
  const { t } = useTranslation();
  const { c } = useTheme();
  // Hide line numbers for old/new snippets without actual positions.
  const numbered = diff.lines.some((line) => line.newNo !== undefined || line.oldNo !== undefined);
  return (
    <View style={[styles.root, { borderColor: c.border }]}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.body}>
        <View style={styles.column}>
          {diff.lines.map((line, index) => {
            const background = line.kind === 'add' ? c.diffAdd : line.kind === 'del' ? c.diffDel : undefined;
            const color = line.kind === 'hunk' ? c.textTertiary : line.kind === 'ctx' ? c.textSecondary : c.text;
            const marker = line.kind === 'add' ? '+' : line.kind === 'del' ? '−' : ' ';
            return (
              <View key={index} style={[styles.line, background ? { backgroundColor: background } : null]}>
                {numbered ? (
                  <Text style={[styles.no, type.code, { color: c.textTertiary, fontFamily: font.mono }]}>
                    {line.kind === 'hunk' ? '' : String(line.newNo ?? line.oldNo ?? '')}
                  </Text>
                ) : null}
                <Text
                  selectable
                  selectionColor={c.selection}
                  style={[styles.text, type.code, { color, fontFamily: font.mono }]}
                >
                  {line.kind === 'hunk' ? line.text : `${marker}${line.text}`}
                </Text>
              </View>
            );
          })}
        </View>
      </ScrollView>
      {diff.truncated ? (
        <Text style={[type.micro, styles.truncated, { color: c.textTertiary }]}>{t('tool.diffTruncated')}</Text>
      ) : null}
    </View>
  );
}

/** Numeric +N −M counts beside the diff title. */
export function DiffStats({ diff }: { diff: DiffSummary }) {
  const { c } = useTheme();
  return (
    <View style={styles.stats}>
      {diff.added > 0 ? (
        <Text style={[type.micro, { color: c.success, fontFamily: font.mono }]}>{`+${diff.added}`}</Text>
      ) : null}
      {diff.removed > 0 ? (
        <Text style={[type.micro, { color: c.danger, fontFamily: font.mono }]}>{`−${diff.removed}`}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { borderRadius: radius.sm, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  body: { paddingVertical: 6, minWidth: '100%' },
  column: { flexGrow: 1 },
  line: { flexDirection: 'row', alignItems: 'flex-start', paddingRight: 12 },
  no: { width: 40, textAlign: 'right', paddingRight: 8, opacity: 0.65 },
  text: { flexShrink: 0 },
  stats: { flexDirection: 'row', gap: 6, alignItems: 'center' },
  truncated: { paddingHorizontal: 10, paddingBottom: 8 },
});
