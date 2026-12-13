import { randomUUID } from 'expo-crypto';
import { router, useLocalSearchParams, useNavigation } from 'expo-router';
import FolderOpen from 'lucide-react-native/icons/folder-open';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { errorCodeOf, errorKey, type ErrorCode } from '@/i18n/errors';
import { paseoDataRuntime as runtime } from '@/paseo/data-runtime';
import { absoluteDirectory, type DirectoryChoice, workspaceAttempt, type WorkspaceAttempt } from '@/paseo/workspace-directory';
import { useApp } from '@/store/app';
import { radius, type, useTheme } from '@/theme';
import { haptic } from '@/ui/haptics';
import { dismissKeyboard } from '@/ui/keyboard';
import { ScreenHeader } from '@/ui/ScreenHeader';
import { SheetRow } from '@/ui/SheetRow';
import { Tap } from '@/ui/Tap';
import { toast } from '@/ui/Toast';

export default function NewWorkspaceScreen() {
  const params = useLocalSearchParams<{ hostId?: string }>();
  const hostId = typeof params.hostId === 'string' ? params.hostId : '';
  return <WorkspaceForm key={hostId} hostId={hostId} />;
}

function WorkspaceForm({ hostId }: { hostId: string }) {
  const { t } = useTranslation();
  const { c } = useTheme();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const host = useApp((state) => state.hosts.find((entry) => entry.id === hostId));
  const access = runtime.workspaceAccess(hostId);
  const unavailable = !host?.online ? 'host_offline' : !access.open ? 'workspace_unsupported' : null;
  const [query, setQuery] = useState('');
  const [path, setPath] = useState('');
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState<'open' | 'create' | null>(null);
  const [failure, setFailure] = useState<ErrorCode | null>(null);
  const pending = useRef(false);
  const attempt = useRef<WorkspaceAttempt | null>(null);

  const submit = async (action: 'open' | 'create') => {
    if (pending.current || unavailable || !path) return;
    pending.current = true;
    setBusy(action);
    setFailure(null);
    dismissKeyboard();
    try {
      let id: string;
      if (action === 'create') {
        const request = workspaceAttempt(attempt.current, path, title, randomUUID);
        attempt.current = request;
        id = await runtime.createWorkspace(hostId, request.path, request.key, request.title);
      } else {
        id = await runtime.openWorkspace(hostId, path);
      }
      if (!navigation.isFocused()) return;
      useApp.getState().setContext(hostId, id);
      void runtime.persistWorkspace(hostId, id).catch(() => toast(t('workspace.saveFailed')));
      haptic.confirm();
      router.dismissTo('/');
    } catch (error) {
      if (navigation.isFocused()) {
        haptic.reject();
        setFailure(errorCodeOf(error) ?? 'workspace_failed');
      }
    } finally {
      pending.current = false;
      setBusy(null);
    }
  };

  const error = unavailable ?? failure;
  return (
    <KeyboardAvoidingView behavior="padding" style={styles.root}>
      <ScreenHeader title={t('newWorkspace.title')} />
      <View style={[styles.content, { paddingBottom: insets.bottom + 12 }]}>
        <Text style={[type.caption, { color: c.textTertiary }]}>{host?.name || t('host.default')}</Text>
        {error ? <Text accessibilityRole="alert" style={[type.bodySmall, { color: c.danger }]}>{t(errorKey(error))}</Text> : null}
        {!path ? (
          <DirectoryPicker
            hostId={hostId}
            query={query}
            onQuery={setQuery}
            onSelect={(value) => { dismissKeyboard(); setPath(value); }}
            projects={access.projects}
            suggestions={access.suggestions}
            disabled={!!unavailable}
          />
        ) : (
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.confirm}>
            <View style={[styles.folder, { backgroundColor: c.elevated }]}>
              <Text selectable style={[type.bodySmall, { color: c.text, flex: 1 }]}>{path}</Text>
              <Tap disabled={!!busy} onPress={() => { setFailure(null); setPath(''); }}>
                <Text style={[type.bodySmall, { color: c.accent }]}>{t('newWorkspace.change')}</Text>
              </Tap>
            </View>
            <Text style={[type.bodySmall, { color: c.textSecondary }]}>{t('newWorkspace.openHint')}</Text>
            <Tap
              disabled={!!busy || !!unavailable}
              onPress={() => void submit('open')}
              style={[styles.action, { backgroundColor: c.ink, opacity: unavailable || busy === 'create' ? 0.4 : 1 }]}
            >
              {busy === 'open' ? <ActivityIndicator color={c.onInk} /> : <Text style={[styles.label, { color: c.onInk }]}>{t('newWorkspace.open')}</Text>}
            </Tap>
            <View style={[styles.divider, { backgroundColor: c.border }]} />
            <Text style={[type.bodySmall, { color: c.textSecondary }]}>{t('newWorkspace.createHint')}</Text>
            <TextInput
              placeholder={t('newWorkspace.name')}
              accessibilityLabel={t('newWorkspace.name')}
              placeholderTextColor={c.textTertiary}
              style={[styles.input, { backgroundColor: c.elevated, color: c.text }]}
              value={title}
              editable={!busy}
              onChangeText={(value) => { setTitle(value); setFailure(null); }}
            />
            <Tap
              disabled={!!busy || !!unavailable}
              onPress={() => void submit('create')}
              style={[styles.action, { backgroundColor: c.elevated, opacity: unavailable || busy === 'open' ? 0.4 : 1 }]}
            >
              {busy === 'create' ? <ActivityIndicator color={c.accent} /> : <Text style={[styles.label, { color: c.accent }]}>{t('newWorkspace.create')}</Text>}
            </Tap>
          </ScrollView>
        )}
      </View>
    </KeyboardAvoidingView>
  );
}

function DirectoryPicker({ hostId, query, onQuery, onSelect, projects, suggestions, disabled }: {
  hostId: string;
  query: string;
  onQuery: (query: string) => void;
  onSelect: (path: string) => void;
  projects: boolean;
  suggestions: boolean;
  disabled: boolean;
}) {
  const { c } = useTheme();
  const { t } = useTranslation();
  const term = query.trim();
  const direct = absoluteDirectory(term);
  const enabled = !disabled && (term ? suggestions : projects);
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<{ term: string; retry: number; choices: DirectoryChoice[]; error?: ErrorCode }>();
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const choices = term ? await runtime.suggestDirectories(hostId, term) : await runtime.listProjects(hostId);
        if (active) setResult({ term, retry, choices });
      } catch (error) {
        if (active) {
          haptic.reject();
          setResult({ term, retry, choices: [], error: errorCodeOf(error) ?? 'workspace_failed' });
        }
      }
    }, term ? 300 : 0);
    return () => { active = false; clearTimeout(timer); };
  }, [hostId, term, enabled, retry]);

  const current = result?.term === term && result.retry === retry ? result : undefined;
  const prompt = t(suggestions ? 'newWorkspace.search' : 'newWorkspace.path');
  return (
    <>
      <TextInput
        placeholder={prompt}
        accessibilityLabel={prompt}
        placeholderTextColor={c.textTertiary}
        autoCorrect={false}
        autoCapitalize="none"
        value={query}
        onChangeText={onQuery}
        onSubmitEditing={() => { if (direct && !disabled) onSelect(direct); }}
        style={[styles.input, { backgroundColor: c.elevated, color: c.text }]}
      />
      {direct ? (
        <SheetRow icon={FolderOpen} disabled={disabled} label={t('newWorkspace.usePath')} description={direct} onPress={() => onSelect(direct)} />
      ) : term && !suggestions && !disabled ? (
        <Text style={[type.caption, { color: c.danger }]}>{t('error.invalid_workspace_path')}</Text>
      ) : null}
      {enabled ? (
        <FlatList
          keyboardShouldPersistTaps="handled"
          data={current?.choices.filter((choice) => choice.path !== direct)}
          keyExtractor={(item) => item.path}
          renderItem={({ item }) => (
            <SheetRow icon={FolderOpen} label={item.name || item.path} description={item.name ? item.path : undefined} onPress={() => onSelect(item.path)} />
          )}
          ListHeaderComponent={!term ? <Text style={[type.caption, { color: c.textTertiary }]}>{t('newWorkspace.projects')}</Text> : undefined}
          ListEmptyComponent={!current ? <ActivityIndicator color={c.textTertiary} /> : current.error ? (
            <Tap onPress={() => setRetry((value) => value + 1)} style={styles.retry}>
              <Text style={[type.bodySmall, { color: c.danger }]}>{t(errorKey(current.error))}</Text>
              <Text style={[type.bodySmall, { color: c.accent }]}>{t('common.retry')}</Text>
            </Tap>
          ) : !direct ? <Text style={[type.bodySmall, { color: c.textTertiary }]}>{t(term ? 'newWorkspace.noResults' : 'newWorkspace.noProjects')}</Text> : undefined}
        />
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { flex: 1, paddingHorizontal: 18, gap: 14 },
  confirm: { gap: 14, paddingBottom: 18 },
  folder: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: radius.md },
  divider: { height: StyleSheet.hairlineWidth, marginVertical: 6 },
  action: { minHeight: 48, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14 },
  label: { ...type.body, fontWeight: '600', textAlign: 'center' },
  input: { ...type.body, borderRadius: radius.md, minHeight: 50, paddingHorizontal: 14 },
  retry: { alignItems: 'center', gap: 10, paddingVertical: 16 },
});
