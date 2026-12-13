import Laptop from 'lucide-react-native/icons/laptop';
import Monitor from 'lucide-react-native/icons/monitor';
import { StyleSheet, View } from 'react-native';

import { useTheme } from '@/theme';
import type { Host } from '@/types';

/** Match the online indicator ring to the background behind the icon. */
export function HostIcon({ host, size = 20, ring }: { host: Host; size?: number; ring?: string }) {
  const { c } = useTheme();
  const Icon = host.platform === 'mac' ? Laptop : Monitor;
  return (
    <View>
      <Icon size={size} color={host.online ? c.textSecondary : c.textTertiary} strokeWidth={1.8} />
      <View style={[styles.dot, { backgroundColor: host.online ? c.online : c.offline, borderColor: ring ?? c.surface }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  dot: { position: 'absolute', right: -3, bottom: -2, width: 9, height: 9, borderRadius: 5, borderWidth: 2 },
});

