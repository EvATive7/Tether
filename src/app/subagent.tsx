import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useStore } from 'zustand';

import { TimelineList } from '@/chat/ChatList';
import { advanceList } from '@/chat/chat-list-state';
import { paseoDataRuntime } from '@/paseo/data-runtime';
import { type, useTheme } from '@/theme';
import { ScreenHeader } from '@/ui/ScreenHeader';

const source = paseoDataRuntime.subagents;
const ignoreScroll = () => {};

export default function SubagentScreen() {
  const { parentId, id } = useLocalSearchParams<{ parentId: string; id: string }>();
  const { t } = useTranslation();
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const available = useStore(source.store, (s) => s.parentId === parentId);
  const tool = useStore(source.store, (s) => s.parentId === parentId ? s.tools.find((child) => child.id === id) : undefined);
  const timeline = useStore(source.store, (s) => s.parentId === parentId && s.timeline?.id === id ? s.timeline : undefined);
  useEffect(() => {
    if (available) return source.openTimeline(parentId, id);
  }, [available, parentId, id]);
  const [previous, setPrevious] = useState<ReturnType<typeof advanceList>>();
  const view = timeline && advanceList(previous, {
    id, items: timeline.items, status: tool?.status === 'running' ? 'running' : 'idle', loaded: !!timeline.cursor,
  });
  if (view !== previous) setPrevious(view);
  let content;
  if (!available) {
    content = <Text style={{ color: c.danger, padding: 18 }}>{t('chat.timelineError')}</Text>;
  } else if (!timeline || !view || (!timeline.cursor && !timeline.failed)) {
    content = <ActivityIndicator color={c.accent} />;
  } else if (!timeline.items.length && !timeline.failed && tool?.status !== 'running') {
    content = <Text style={{ color: c.textTertiary, padding: 18 }}>{t('subagents.empty')}</Text>;
  } else {
    content = <TimelineList conversationId={id} view={view} timelineFailed={!!timeline.failed} readOnly={source} onScrolled={ignoreScroll} />;
  }
  return (
    <View style={{ flex: 1, paddingBottom: insets.bottom }}>
      <ScreenHeader title={t('subagents.tools')} />
      <Text numberOfLines={2} style={[type.bodySmall, { marginHorizontal: 18, color: c.textSecondary }]}>
        {tool?.title || tool?.description || id}
      </Text>
      {content}
    </View>
  );
}
