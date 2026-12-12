import { useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Platform, StyleSheet, TextInput, View } from 'react-native';

import { itemText, parseItemIds } from '@/chat/item-text';
import { useApp } from '@/store/app';
import { type, useTheme } from '@/theme';
import { ScreenHeader } from '@/ui/ScreenHeader';

const noop = () => undefined;

/**
 * 选择文本页：用一个 TextInput 显示整条消息的原始 Markdown，可以任意跨段框选复制。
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
      <TextInput
        value={text}
        // Android 上 RN 把 editable={false} 映射成 isEnabled=false，选择也会一起失效，
        // 所以只在 iOS 上关编辑；Android 用 showSoftInputOnFocus={false} 挡住键盘。
        editable={Platform.OS !== 'android'}
        showSoftInputOnFocus={false}
        onChangeText={noop}
        multiline
        scrollEnabled
        selectTextOnFocus={false}
        selectionColor={c.selection}
        textAlignVertical="top"
        style={[styles.input, type.bodySmall, { color: c.text }]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  input: { flex: 1, paddingHorizontal: 20, paddingTop: 8, paddingBottom: 24 },
});
