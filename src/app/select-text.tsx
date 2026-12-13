import { useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { parseItemIds } from '@/chat/item-text';
import { selectTextSource } from '@/chat/select-text-source';
import { useApp } from '@/store/app';
import { font, type, useTheme } from '@/theme';
import { ScreenHeader } from '@/ui/ScreenHeader';

/**
 * Render raw Markdown in one selectable Text for cross-paragraph copying.
 * Native selections cannot span the separate Text nodes used in chat.
 * Read-only TextInput prevented copying selected text on Android devices.
 * Load by ID to keep long text out of URLs. Code blocks use a temporary store draft (draft=1).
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
