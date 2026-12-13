import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import type { LucideIcon } from 'lucide-react-native';
import Camera from 'lucide-react-native/icons/camera';
import FileUp from 'lucide-react-native/icons/file-up';
import Images from 'lucide-react-native/icons/images';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import type { Attachment } from '@/types';
import { radius, type, useTheme } from '@/theme';
import { Sheet } from '@/ui/Sheet';
import { Tap } from '@/ui/Tap';
import { toast } from '@/ui/Toast';

type Props = { visible: boolean; onClose: () => void; onPicked: (list: Attachment[]) => void };

let n = 0;
const aid = () => `att${Date.now().toString(36)}${++n}`;

const fromImage = (a: ImagePicker.ImagePickerAsset): Attachment => ({
  id: aid(),
  kind: 'image',
  name: a.fileName ?? `photo-${Date.now()}.jpg`,
  uri: a.uri,
  mimeType: a.mimeType ?? 'image/jpeg',
  size: a.fileSize ?? 0,
  width: a.width,
  height: a.height,
});

export function AttachSheet({ visible, onClose, onPicked }: Props) {
  const { t } = useTranslation();
  // Handle picker rejections such as blocked launches or missing apps.
  const guard = (fn: () => Promise<void>) => () => {
    onClose();
    fn().catch(() => toast(t('attach.openFailed')));
  };
  const camera = guard(async () => {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      toast(t('attach.noCameraPermission'));
      return;
    }
    const r = await ImagePicker.launchCameraAsync({ quality: 0.85 });
    if (!r.canceled) onPicked(r.assets.map(fromImage));
  });
  const photos = guard(async () => {
    const r = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: true,
      selectionLimit: 8,
      quality: 0.85,
    });
    if (!r.canceled) onPicked(r.assets.map(fromImage));
  });
  const files = guard(async () => {
    const r = await DocumentPicker.getDocumentAsync({ multiple: true, copyToCacheDirectory: true });
    if (r.canceled) return;
    onPicked(
      r.assets.map((a) => {
        const isImage = a.mimeType?.startsWith('image/');
        return {
          id: aid(),
          kind: isImage ? 'image' : 'file',
          name: a.name,
          uri: a.uri,
          mimeType: a.mimeType ?? 'application/octet-stream',
          size: a.size ?? 0,
        };
      }),
    );
  });

  return (
    <Sheet visible={visible} onClose={onClose}>
      <View style={styles.grid}>
        <Tile icon={Camera} label={t('attach.camera')} onPress={camera} />
        <Tile icon={Images} label={t('attach.photos')} onPress={photos} />
        <Tile icon={FileUp} label={t('attach.files')} onPress={files} />
      </View>
    </Sheet>
  );
}

function Tile({ icon: Icon, label, onPress }: { icon: LucideIcon; label: string; onPress: () => void }) {
  const { c } = useTheme();
  return (
    <Tap onPress={onPress} scale={0.95} style={[styles.tile, { backgroundColor: c.elevated }]}>
      <Icon size={24} color={c.text} strokeWidth={1.7} />
      <Text style={[type.bodySmall, { color: c.text }]}>{label}</Text>
    </Tap>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', gap: 10, paddingTop: 6, paddingBottom: 8 },
  tile: { flex: 1, height: 92, borderRadius: radius.lg, alignItems: 'center', justifyContent: 'center', gap: 8 },
});
