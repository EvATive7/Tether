import type { LucideIcon } from 'lucide-react-native';
import Check from 'lucide-react-native/icons/check';
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { radius, type, useTheme } from '@/theme';
import { Tap } from './Tap';

type Props = {
  icon?: LucideIcon;
  leading?: ReactNode;
  label: string;
  description?: string;
  selected?: boolean;
  haptics?: 'selection';
  disabled?: boolean;
  danger?: boolean;
  trailing?: ReactNode;
  onPress?: () => void;
  onLongPress?: () => void;
  accessibilityHint?: string;
};

export function SheetRow({
  icon: Icon, leading, label, description, selected, haptics, disabled, danger, trailing, onPress, onLongPress, accessibilityHint,
}: Props) {
  const { c } = useTheme();
  const color = danger ? c.danger : disabled ? c.textTertiary : c.text;
  return (
    <Tap
      scale={0.985}
      highlight
      haptics={disabled || selected ? false : haptics}
      disabled={disabled}
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityHint={accessibilityHint}
      style={styles.row}
    >
      {leading ?? (Icon ? <Icon size={20} color={danger ? c.danger : c.textSecondary} strokeWidth={1.8} /> : null)}
      <View style={styles.body}>
        <Text style={[type.body, { color, fontWeight: selected ? '600' : '400' }]}>{label}</Text>
        {description ? <Text style={[type.caption, { color: c.textTertiary }]}>{description}</Text> : null}
      </View>
      {trailing}
      {selected ? <Check size={18} color={c.text} strokeWidth={2.2} /> : null}
    </Tap>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    minHeight: 52,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.md,
  },
  body: { flex: 1, gap: 1 },
});
