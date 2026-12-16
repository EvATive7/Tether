import { router } from 'expo-router';
import Archive from 'lucide-react-native/icons/archive';
import CornerLeftUp from 'lucide-react-native/icons/corner-left-up';
import Network from 'lucide-react-native/icons/network';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useStore } from 'zustand';
import { useShallow } from 'zustand/react/shallow';

import { activeLocale } from '@/i18n';
import { paseoDataRuntime } from '@/paseo/data-runtime';
import { canArchiveChild, childConversations, childStatus, subagentCounts } from '@/paseo/subagents';
import { useApp } from '@/store/app';
import { radius, type, useTheme } from '@/theme';
import { withKeyboardDismiss } from '@/ui/keyboard';
import { Sheet, SheetSection } from '@/ui/Sheet';
import { Tap } from '@/ui/Tap';
import { useArchiveConversation } from './use-archive-conversation';

function openChat(id: string) {
  const state = useApp.getState();
  const target = state.conversations[id];
  if (!target) return;
  state.setContext(target.hostId, target.workspaceId);
  state.open(id);
}

export function SubagentBar({ id }: { id: string }) {
  const { c } = useTheme();
  const { t } = useTranslation();
  const [visible, setVisible] = useState(false);
  const archive = useArchiveConversation();
  const parentId = useApp((s) => {
    const parent = s.conversations[id]?.parentId;
    return parent && s.conversations[parent] ? parent : undefined;
  });
  const children = useApp(useShallow((s) => childConversations(s.conversations, id)));
  const tools = useStore(paseoDataRuntime.subagents.store, (s) => s.parentId === id ? s.tools : undefined) ?? [];
  const counts = subagentCounts(children, tools);
  if (!counts && !parentId) return null;
  const pill = [styles.pill, { backgroundColor: c.elevated }];
  const label = [type.caption, { color: c.accent, flexShrink: 1 }];
  const date = new Intl.DateTimeFormat(activeLocale(), { dateStyle: 'short', timeStyle: 'short' });
  return (
    <View style={styles.bar}>
      {parentId ? (
        <Tap style={pill} onPress={withKeyboardDismiss(() => openChat(parentId))}>
          <CornerLeftUp size={14} color={c.accent} />
          <Text style={label} numberOfLines={1}>{t('subagents.back')}</Text>
        </Tap>
      ) : null}
      {counts ? (
        <Tap style={pill} onPress={withKeyboardDismiss(() => setVisible(true))}>
          <Network size={14} color={c.accent} />
          <Text style={label} numberOfLines={1}>
            {t('subagents.count', { count: counts.total })}
            {counts.running ? ` · ${t('subagents.runningCount', { count: counts.running })}` : null}
          </Text>
        </Tap>
      ) : null}
      <Sheet visible={visible && !!counts} onClose={() => setVisible(false)} title={t('subagents.title')}>
        {children.length ? (
          <SheetSection label={t('subagents.paseo')}>
            {children.map((child) => (
              <View key={child.id} style={styles.row}>
                <Tap highlight style={styles.entry} onPress={() => { setVisible(false); openChat(child.id); }}>
                  <Text numberOfLines={2} style={[type.body, { color: c.text }]}>{child.title || t('chat.untitled')}</Text>
                  <Text style={[type.caption, { color: c.textSecondary }]}>
                    {t(`subagents.${childStatus(child)}`)} · {date.format(child.updatedAt)}
                  </Text>
                </Tap>
                {canArchiveChild(child) ? (
                  <Tap style={styles.archive} accessibilityLabel={t('common.archive')} onPress={() => {
                    archive(child.id);
                    if (counts?.total === 1) setVisible(false);
                  }}>
                    <Archive size={18} color={c.textSecondary} />
                  </Tap>
                ) : null}
              </View>
            ))}
          </SheetSection>
        ) : null}
        {tools.length ? (
          <SheetSection label={t('subagents.tools')}>
            {tools.map((tool) => (
              <Tap highlight key={tool.id} style={styles.entry} onPress={() => {
                setVisible(false);
                router.push({ pathname: '/subagent', params: { parentId: id, id: tool.id } });
              }}>
                <Text style={[type.body, { color: c.text }]} numberOfLines={2}>{tool.title || tool.description || tool.id}</Text>
                <Text style={[type.caption, { color: c.textSecondary }]} numberOfLines={2}>
                  {t(`subagents.${tool.status}`)}{tool.title && tool.description ? ` · ${tool.description}` : null}
                </Text>
              </Tap>
            ))}
          </SheetSection>
        ) : null}
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingHorizontal: 12, paddingTop: 4, paddingBottom: 6 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: radius.pill, paddingHorizontal: 12, minHeight: 34 },
  row: { flexDirection: 'row', alignItems: 'center' },
  entry: { flexGrow: 1, flexShrink: 1, padding: 12, gap: 4, borderRadius: radius.md },
  archive: { padding: 14 },
});
