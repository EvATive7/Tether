import RotateCw from 'lucide-react-native/icons/rotate-cw';
import TriangleAlert from 'lucide-react-native/icons/triangle-alert';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { paseoDataRuntime } from '@/paseo/data-runtime';
import { useApp } from '@/store/app';
import { radius, type, useTheme } from '@/theme';
import { haptic } from '@/ui/haptics';
import { Tap } from '@/ui/Tap';

/**
 * agent 出错（快照 status === 'error' 或 provider 不可用）时的横幅，贴在输入框上方。
 * 状态恢复后快照会把 agentError 清掉，横幅自然消失。
 */
export function AgentErrorBanner({ conversationId }: { conversationId?: string }) {
  const { t } = useTranslation();
  const { c } = useTheme();
  const agentError = useApp((state) => (conversationId ? state.conversations[conversationId]?.agentError : undefined));
  const [expanded, setExpanded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  if (!agentError || !conversationId) return null;
  const message = agentError.message
    ?? (agentError.providerUnavailable ? t('chat.agentUnavailable') : '');
  return (
    <View style={[styles.banner, { backgroundColor: c.surface, borderColor: c.danger }]}>
      <Tap scale={1} onPress={() => setExpanded((value) => !value)} style={styles.head}>
        <TriangleAlert size={15} color={c.danger} />
        <Text style={[type.bodySmall, { color: c.danger, fontWeight: '600', flex: 1 }]}>{t('chat.agentErrorTitle')}</Text>
        <Tap
          haptics="tap"
          disabled={refreshing}
          onPress={async () => {
            haptic.tap();
            setRefreshing(true);
            try {
              await paseoDataRuntime.refreshAgent(conversationId);
            } catch {
              // 失败就保持横幅：下一次快照或用户再点一次都行。
            } finally {
              setRefreshing(false);
            }
          }}
          style={styles.refresh}
          accessibilityLabel={t('chat.agentRefresh')}
        >
          {refreshing ? <ActivityIndicator size="small" color={c.textSecondary} /> : <RotateCw size={14} color={c.textSecondary} />}
          <Text style={[type.caption, { color: c.textSecondary, fontWeight: '600' }]}>{t('chat.agentRefresh')}</Text>
        </Tap>
      </Tap>
      {message ? (
        <Text
          selectable
          numberOfLines={expanded ? undefined : 2}
          selectionColor={c.selection}
          style={[type.caption, { color: c.textSecondary }]}
        >
          {message}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    marginHorizontal: 12,
    marginBottom: 6,
    borderRadius: radius.lg,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 6,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  refresh: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingVertical: 4, paddingHorizontal: 6 },
});
