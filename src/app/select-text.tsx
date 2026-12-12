import { useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { parseItemIds } from '@/chat/item-text';
import { selectTextSource } from '@/chat/select-text-source';
import { useApp } from '@/store/app';
import { font, type, useTheme } from '@/theme';
import { ScreenHeader } from '@/ui/ScreenHeader';

/**
 * 选择文本页：整条消息的原始 Markdown 放进同一个 selectable Text，可以跨段框选并用系统菜单复制。
 * 聊天里每个 Markdown 块是独立的 Text，原生选区跨不过去，所以需要这一页。
 * 不用 TextInput：之前的只读 TextInput 方案在 Android 真机上选中后无法复制。
 * 条目文本从 store 里按 id 取，长文本不走 URL 参数；代码块走 store 里的临时草稿（`draft=1`）。
 */
export default function SelectTextScreen() {
  const { t } = useTranslation();
  const { c } = useTheme();
  const params = useLocalSearchParams<{ conversationId?: string | string[]; itemId?: string | string[]; draft?: string | string[] }>();
  const conversationId = typeof params.conversationId === 'string' ? params.conversationId : '';
  const itemIds = parseItemIds(typeof params.itemId === 'string' ? params.itemId : undefined);
  const draftMode = params.draft === '1';
  const draft = useApp((state) => (draftMode ? state.selectTextDraft : null));
  const conversation = useApp((state) => (conversationId ? state.conversations[conversationId] : undefined));
  const source = selectTextSource({ draft, conversation, itemIds });

  return (
    <View style={[styles.root, { backgroundColor: c.bg }]}>
      <ScreenHeader title={t('chat.selectText')} />
      <ScrollView contentContainerStyle={styles.content}>
        <Text
          selectable
          selectionColor={source.mono ? c.codeSelection : c.selection}
          style={source.mono
            ? [type.code, { color: c.text, fontFamily: font.mono }]
            : [type.bodySmall, { color: c.text }]}
        >
          {source.text}
        </Text>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 24 },
});
