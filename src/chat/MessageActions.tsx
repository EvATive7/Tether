import * as Clipboard from 'expo-clipboard';
import { Copy, TextSelect, X } from 'lucide-react-native';
import { useState } from 'react';
import { Modal, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { create } from 'zustand';

import { type, useTheme } from '@/theme';
import { haptic } from '@/ui/haptics';
import { Sheet } from '@/ui/Sheet';
import { SheetRow } from '@/ui/SheetRow';
import { Tap } from '@/ui/Tap';
import { toast } from '@/ui/Toast';

const useTarget = create<{ text: string | null }>(() => ({ text: null }));
export const openMessageActions = (text: string) => useTarget.setState({ text });

/** 长按消息后的操作：复制、选择文本。 */
export function MessageActions() {
  const text = useTarget((s) => s.text);
  const [selecting, setSelecting] = useState<string | null>(null);
  const close = () => useTarget.setState({ text: null });
  return (
    <>
      <Sheet visible={text !== null} onClose={close}>
        <SheetRow
          icon={Copy}
          label="复制"
          onPress={async () => {
            await Clipboard.setStringAsync(text ?? '');
            haptic.light();
            close();
            toast('已复制');
          }}
        />
        <SheetRow
          icon={TextSelect}
          label="选择文本"
          onPress={() => {
            const target = text;
            close();
            // 等 Sheet 的 Modal 关闭动画结束后再打开全屏 Modal，避免 Android 双 Modal 叠加冲突
            setTimeout(() => setSelecting(target), 220);
          }}
        />
      </Sheet>
      <SelectText text={selecting} onClose={() => setSelecting(null)} />
    </>
  );
}

function SelectText({ text, onClose }: { text: string | null; onClose: () => void }) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={text !== null} animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <View style={[styles.root, { backgroundColor: c.bg, paddingTop: insets.top }]}>
        <View style={styles.head}>
          <Tap onPress={onClose} hitSlop={12} style={styles.close}>
            <X size={22} color={c.text} />
          </Tap>
          <Text style={[type.title, { color: c.text, fontWeight: '600' }]}>选择文本</Text>
          <View style={styles.close} />
        </View>
        <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: insets.bottom + 40 }}>
          <Text selectable style={[type.body, { color: c.text }]}>
            {text}
          </Text>
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  head: { height: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 8 },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
});
