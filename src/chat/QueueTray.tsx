import ChevronDown from 'lucide-react-native/icons/chevron-down';
import Paperclip from 'lucide-react-native/icons/paperclip';
import Pencil from 'lucide-react-native/icons/pencil';
import X from 'lucide-react-native/icons/x';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { paseoDataRuntime } from '@/paseo/data-runtime';
import { useApp } from '@/store/app';
import { radius, type, useTheme } from '@/theme';
import type { Attachment } from '@/types';
import { haptic } from '@/ui/haptics';
import { Tap } from '@/ui/Tap';
import { toast } from '@/ui/Toast';
import { presentQueue, withdrawOutcome } from './queue';

const ROW_HEIGHT = 58;
/** Show up to three rows before scrolling within the tray. */
const MAX_VISIBLE_ROWS = 3;

/**
 * The queue tray above the composer offers only edit and delete.
 * Timeline and queue subscriptions handle dequeued messages to avoid duplicates.
 */
export function QueueTray({
  conversationId,
  onRestore,
}: {
  conversationId: string;
  onRestore: (text: string, attachments: Attachment[]) => void;
}) {
  const { t } = useTranslation();
  const { c } = useTheme();
  const items = useApp((state) => state.queues[conversationId]);
  const [collapsed, setCollapsed] = useState(false);
  const [busy, setBusy] = useState<readonly string[]>([]);
  if (!items?.length) return null;

  const rows = presentQueue(items, { busy: new Set(busy) });

  const run = async (messageId: string, mode: 'edit' | 'delete') => {
    if (busy.includes(messageId)) return;
    setBusy((current) => [...current, messageId]);
    try {
      const withdrawn = await paseoDataRuntime.withdrawQueuedMessage(conversationId, messageId);
      const outcome = withdrawOutcome({ withdrawn: withdrawn !== null });
      if (outcome === 'already_sending') {
        toast(t('queue.alreadySending'));
        return;
      }
      haptic.confirm();
      if (mode === 'edit' && withdrawn) onRestore(withdrawn.text, withdrawn.attachments);
    } catch {
      toast(t('queue.failed'));
    } finally {
      setBusy((current) => current.filter((id) => id !== messageId));
    }
  };

  return (
    <View style={[styles.tray, { backgroundColor: c.surface, borderColor: c.border }]}>
      <Tap
        onPress={() => setCollapsed((value) => !value)}
        style={styles.head}
        accessibilityLabel={collapsed ? t('queue.expand') : t('queue.collapse')}
      >
        <Text style={[type.caption, { color: c.textSecondary, fontWeight: '600', flex: 1 }]}>
          {t('queue.count', { count: rows.length })}
        </Text>
        <View style={collapsed ? undefined : styles.chevronOpen}>
          <ChevronDown size={15} color={c.textTertiary} />
        </View>
      </Tap>
      {collapsed ? null : (
        <ScrollView style={{ maxHeight: ROW_HEIGHT * MAX_VISIBLE_ROWS }} keyboardShouldPersistTaps="handled" nestedScrollEnabled>
          {rows.map((row) => (
            <View key={row.id} style={[styles.row, { borderTopColor: c.border }]}>
              <View style={styles.body}>
                <Text numberOfLines={2} style={[type.bodySmall, { color: row.disabled ? c.textTertiary : c.text }]}>
                  {row.preview || t('queue.attachmentOnly')}
                </Text>
                {row.attachmentCount > 0 ? (
                  <View style={styles.meta}>
                    <Paperclip size={12} color={c.textTertiary} />
                    <Text style={[type.micro, { color: c.textTertiary }]}>
                      {t('queue.attachmentCount', { count: row.attachmentCount })}
                    </Text>
                  </View>
                ) : null}
              </View>
              {row.editable ? (
                <Tap
                  disabled={row.disabled}
                  onPress={() => void run(row.id, 'edit')}
                  style={[styles.iconBtn, { opacity: row.disabled ? 0.35 : 1 }]}
                  accessibilityLabel={t('queue.edit')}
                >
                  <Pencil size={15} color={c.textSecondary} />
                </Tap>
              ) : null}
              <Tap
                disabled={row.disabled}
                onPress={() => void run(row.id, 'delete')}
                style={[styles.iconBtn, { opacity: row.disabled ? 0.35 : 1 }]}
                accessibilityLabel={t('queue.delete')}
              >
                <X size={16} color={c.textSecondary} />
              </Tap>
            </View>
          ))}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  tray: {
    marginHorizontal: 12,
    marginBottom: 6,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingVertical: 8 },
  chevronOpen: { transform: [{ rotate: '180deg' }] },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingLeft: 14,
    paddingRight: 6,
    paddingVertical: 8,
    minHeight: ROW_HEIGHT,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  body: { flex: 1, gap: 2 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  iconBtn: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center' },
});
