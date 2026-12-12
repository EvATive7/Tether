import { useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { itemText, parseItemIds } from '@/chat/item-text';
import { useApp } from '@/store/app';
import { type, useTheme } from '@/theme';
import { ScreenHeader } from '@/ui/ScreenHeader';

/**
 * 选择文本页：整条消息的原始 Markdown 放进同一个 selectable Text，可以跨段框选并用系统菜单复制。
 * 聊天里每个 Markdown 块是独立的 Text，原生选区跨不过去，所以需要这一页。
 * 不用 TextInput：之前的只读 TextInput 方案在 Android 真机上选中后无法复制。
 * 条目文本从 store 里按 id 取，长文本不走 URL 参数。
 */
export default function SelectTextScreen() {
  const { t } = useTranslation();
  const { c } = useTheme();
  const params = useLocalSearchParams<{ conversationId?: string | string[]; itemId?: string | string[] }>();
  const conversationId = typeof params.conversationId === 'string' ? params.conversationId : '';
  const itemIds = parseItemIds(typeof params.itemId === 'string' ? params.itemId : undefined);
  const text = useApp((state) => itemText(state.conversations[conversationId], itemIds));

  return (
    <View style={[styles.root, { backgroundColor: c.bg }]}>
      <ScreenHeader title={t('chat.selectText')} />
      <ScrollView contentContainerStyle={styles.content}>
        <Text selectable selectionColor={c.selection} style={[type.bodySmall, { color: c.text }]}>
          {text}
        </Text>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 24 },
});
