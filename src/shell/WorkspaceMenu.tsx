import Archive from 'lucide-react-native/icons/archive';
import Pencil from 'lucide-react-native/icons/pencil';
import Pin from 'lucide-react-native/icons/pin';
import PinOff from 'lucide-react-native/icons/pin-off';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { paseoDataRuntime } from '@/paseo/data-runtime';
import { useApp } from '@/store/app';
import { radius, type, useTheme } from '@/theme';
import type { Workspace } from '@/types';
import { haptic } from '@/ui/haptics';
import { Sheet } from '@/ui/Sheet';
import { SheetRow } from '@/ui/SheetRow';
import { Tap } from '@/ui/Tap';
import { toast } from '@/ui/Toast';

type Props = { workspace: Workspace | null; onClose: () => void };
type Action = 'pin' | 'rename' | 'archive';

export function WorkspaceMenu({ workspace: target, onClose }: Props) {
  const { t } = useTranslation();
  const { c } = useTheme();
  const [editing, setEditing] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [saving, setSaving] = useState(false);
  const request = useRef<symbol | null>(null);
  // Keep content on close. Reset subpages only on reopen so subscriptions preserve input.
  const [last, setLast] = useState(target);
  const [prev, setPrev] = useState(target);
  if (target !== prev) {
    setPrev(target);
    if (target) {
      setLast(target);
      setEditing(null);
      setConfirm(false);
      setSaving(false);
    }
  }
  const selected = target ?? last;
  const live = useApp((s) => target && s.workspaces.find((w) => w.hostId === target.hostId && w.id === target.id));
  const online = useApp((s) => selected && s.hosts.find((h) => h.id === selected.hostId)?.online);
  const workspace = live ?? selected;
  const canPin = workspace && online && paseoDataRuntime.supportsWorkspacePinning(workspace.hostId);
  const canManage = workspace && online && paseoDataRuntime.supportsWorkspaceManagement(workspace.hostId);

  useEffect(() => {
    if (target && (!live || (!canPin && !canManage))) {
      request.current = null;
      onClose();
    }
  }, [target, live, canPin, canManage, onClose]);

  if (!workspace) return null;
  const { hostId, id, name, pinnedAt } = workspace;
  const close = () => {
    request.current = null;
    onClose();
  };
  const run = async (action: Action) => {
    const title = editing?.trim() ?? '';
    if (request.current || (action === 'rename' && !title)) return;
    const token = Symbol();
    request.current = token;
    setSaving(true);
    try {
      if (action === 'pin') await paseoDataRuntime.setWorkspacePinned(hostId, id, !pinnedAt);
      if (action === 'rename') await paseoDataRuntime.renameWorkspace(hostId, id, title);
      if (action === 'archive') await paseoDataRuntime.archiveWorkspace(hostId, id);
      haptic.confirm();
      if (request.current === token) close();
    } catch {
      toast(t(`workspace.${action}Failed`));
      if (request.current === token) {
        request.current = null;
        setSaving(false);
      }
    }
  };

  return (
    <Sheet visible={!!target} onClose={close} title={name}>
      {editing !== null || confirm ? (
        <View style={styles.form}>
          {confirm ? (
            <>
              <Text style={[type.bodySmall, { color: c.textSecondary, textAlign: 'center' }]}>
                {t('workspace.archiveBody')}
              </Text>
              <Tap disabled={saving} onPress={() => setConfirm(false)} style={[styles.button, { backgroundColor: c.elevated }]}>
                <Text style={[type.body, { color: c.text }]}>{t('common.cancel')}</Text>
              </Tap>
            </>
          ) : (
            <TextInput
              autoFocus
              selectTextOnFocus
              value={editing ?? ''}
              onChangeText={setEditing}
              editable={!saving}
              style={[type.body, styles.input, { color: c.text, backgroundColor: c.elevated }]}
              cursorColor={c.accent}
              selectionColor={c.selection}
              selectionHandleColor={c.accent}
              returnKeyType="done"
              onSubmitEditing={() => void run('rename')}
            />
          )}
          <Tap
            disabled={saving || (!confirm && !editing?.trim())}
            onPress={() => void run(confirm ? 'archive' : 'rename')}
            style={[styles.button, { backgroundColor: confirm ? c.danger : c.ink, opacity: confirm || editing?.trim() ? 1 : 0.35 }]}
          >
            {saving ? <ActivityIndicator color={confirm ? '#fff' : c.onInk} /> : (
              <Text style={[type.body, { color: confirm ? '#fff' : c.onInk, fontWeight: '600' }]}>
                {t(confirm ? 'common.archive' : 'common.save')}
              </Text>
            )}
          </Tap>
        </View>
      ) : (
        <>
          {canPin ? (
            <SheetRow
              icon={pinnedAt ? PinOff : Pin}
              label={t(pinnedAt ? 'workspace.unpin' : 'workspace.pin')}
              disabled={saving}
              onPress={() => void run('pin')}
            />
          ) : null}
          {canManage ? (
            <>
              <SheetRow icon={Pencil} label={t('common.rename')} disabled={saving} onPress={() => setEditing(name)} />
              <SheetRow icon={Archive} label={t('common.archive')} disabled={saving} danger onPress={() => setConfirm(true)} />
            </>
          ) : null}
        </>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  form: { gap: 12, paddingHorizontal: 4, paddingBottom: 4 },
  input: { borderRadius: radius.md, paddingHorizontal: 14, height: 50 },
  button: { height: 48, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
});
