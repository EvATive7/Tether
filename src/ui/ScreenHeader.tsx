import { router } from 'expo-router';
import ArrowLeft from 'lucide-react-native/icons/arrow-left';
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { type, useTheme } from '@/theme';
import { Tap } from './Tap';

export function ScreenHeader({ title, action }: { title: string; action?: ReactNode }) {
  const { t } = useTranslation();
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.header, { paddingTop: insets.top }]}>
      <Tap haptics="tap" onPress={() => router.back()} style={styles.back} accessibilityLabel={t('common.back')}>
        <ArrowLeft size={22} color={c.text} strokeWidth={1.9} />
      </Tap>
      <Text style={[type.title, { color: c.text, fontWeight: '600', flex: 1 }]}>{title}</Text>
      {action}
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 6, paddingBottom: 4, gap: 4 },
  back: { width: 46, height: 46, alignItems: 'center', justifyContent: 'center' },
});
