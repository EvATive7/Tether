import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { useState } from 'react';

import { activeLocale } from '@/i18n';
import { useApp } from '@/store/app';
import { type, useTheme } from '@/theme';
import type { AgentUsage } from '@/types';
import { Sheet } from '@/ui/Sheet';
import { Tap } from '@/ui/Tap';
import { contextUsagePercent, usageTone } from './usage';

const RING = 18;
const STROKE = 2.6;
const RADIUS = (RING - STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

/**
 * 输入框工具栏里的上下文用量指示：环形进度 + 百分比。
 * 没有用量数据时什么都不显示（不显示 0%）。点开看明细。
 */
export function ContextUsageIndicator({ conversationId }: { conversationId?: string }) {
  const { t } = useTranslation();
  const { c } = useTheme();
  const usage = useApp((state) => (conversationId ? state.conversations[conversationId]?.usage : undefined));
  const [open, setOpen] = useState(false);
  const percent = contextUsagePercent(usage);
  if (percent === undefined) return null;
  const tone = usageTone(percent);
  const color = tone === 'danger' ? c.danger : tone === 'warning' ? c.warn : c.accent;
  return (
    <>
      <Tap
        haptics="tap"
        onPress={() => setOpen(true)}
        style={[styles.pill, { backgroundColor: c.elevated }]}
        accessibilityLabel={t('usage.contextTitle')}
      >
        <Svg width={RING} height={RING}>
          <Circle cx={RING / 2} cy={RING / 2} r={RADIUS} stroke={c.borderStrong} strokeWidth={STROKE} fill="none" />
          <Circle
            cx={RING / 2}
            cy={RING / 2}
            r={RADIUS}
            stroke={color}
            strokeWidth={STROKE}
            fill="none"
            strokeDasharray={`${CIRCUMFERENCE}`}
            strokeDashoffset={CIRCUMFERENCE * (1 - percent / 100)}
            strokeLinecap="round"
            transform={`rotate(-90 ${RING / 2} ${RING / 2})`}
          />
        </Svg>
        <Text style={[styles.percent, { color }]}>{`${percent}%`}</Text>
      </Tap>
      <UsageSheet visible={open} onClose={() => setOpen(false)} usage={usage} percent={percent} />
    </>
  );
}

/** 上下文用量明细：used / max、input / cached / output、成本（有才显示）。 */
export function UsageSheet({
  visible,
  onClose,
  usage,
  percent,
}: {
  visible: boolean;
  onClose: () => void;
  usage: AgentUsage | undefined;
  percent: number | undefined;
}) {
  const { t } = useTranslation();
  const { c } = useTheme();
  const locale = activeLocale();
  const numbers = new Intl.NumberFormat(locale);
  const money = new Intl.NumberFormat(locale, { style: 'currency', currency: 'USD', maximumFractionDigits: 4 });
  const tone = percent === undefined ? 'default' : usageTone(percent);
  const color = tone === 'danger' ? c.danger : tone === 'warning' ? c.warn : c.text;
  const rows: { label: string; value: string }[] = [];
  if (usage?.contextWindowUsedTokens !== undefined) {
    rows.push({
      label: t('usage.context'),
      value: t('usage.usedOf', {
        used: numbers.format(usage.contextWindowUsedTokens),
        max: usage.contextWindowMaxTokens === undefined ? '—' : numbers.format(usage.contextWindowMaxTokens),
      }),
    });
  }
  if (usage?.inputTokens !== undefined) rows.push({ label: t('usage.input'), value: numbers.format(usage.inputTokens) });
  if (usage?.cachedInputTokens !== undefined) rows.push({ label: t('usage.cached'), value: numbers.format(usage.cachedInputTokens) });
  if (usage?.outputTokens !== undefined) rows.push({ label: t('usage.output'), value: numbers.format(usage.outputTokens) });
  if (usage?.totalCostUsd !== undefined) rows.push({ label: t('usage.cost'), value: money.format(usage.totalCostUsd) });

  return (
    <Sheet visible={visible} onClose={onClose} title={t('usage.contextTitle')}>
      {rows.length === 0 ? (
        <Text style={[type.bodySmall, styles.empty, { color: c.textTertiary }]}>{t('usage.unavailable')}</Text>
      ) : (
        <View style={styles.sheet}>
          {percent === undefined ? null : (
            <Text style={[type.h2, { color, fontWeight: '600' }]}>{`${percent}%`}</Text>
          )}
          {rows.map((row) => (
            <View key={row.label} style={[styles.sheetRow, { borderTopColor: c.border }]}>
              <Text style={[type.bodySmall, { color: c.textSecondary, flex: 1 }]}>{row.label}</Text>
              <Text style={[type.bodySmall, { color: c.text, fontWeight: '600' }]}>{row.value}</Text>
            </View>
          ))}
        </View>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 36,
    paddingHorizontal: 10,
    borderRadius: 18,
    flexShrink: 0,
  },
  percent: { fontSize: 12.5, fontWeight: '600' },
  sheet: { paddingHorizontal: 4, paddingBottom: 8, gap: 2 },
  sheetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 11,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  empty: { paddingVertical: 16, textAlign: 'center' },
});
