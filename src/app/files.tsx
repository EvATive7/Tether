import { FlashList } from '@shopify/flash-list';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import ArrowLeft from 'lucide-react-native/icons/arrow-left';
import ChevronRight from 'lucide-react-native/icons/chevron-right';
import FileArchive from 'lucide-react-native/icons/file-archive';
import FileCode from 'lucide-react-native/icons/file-code';
import FileImage from 'lucide-react-native/icons/file-image';
import FileText from 'lucide-react-native/icons/file-text';
import Folder from 'lucide-react-native/icons/folder';
import RefreshCw from 'lucide-react-native/icons/refresh-cw';
import Search from 'lucide-react-native/icons/search';
import X from 'lucide-react-native/icons/x';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, BackHandler, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { fileErrorCode, fileExtension, type FileErrorCode } from '@/files/format';
import {
  breadcrumbs,
  DIRECTORY_ROOT,
  entryMeta,
  filterEntries,
  joinDirectory,
  parentDirectory,
  sortEntries,
  type FileEntry,
} from '@/files/listing';
import { activeLocale } from '@/i18n';
import { paseoDataRuntime } from '@/paseo/data-runtime';
import { type, useTheme } from '@/theme';
import { Tap } from '@/ui/Tap';

type ListingState = {
  path: string;
  entries: FileEntry[];
  /** Read the clock for relative times only in async callbacks outside render. */
  now: number;
  loading: boolean;
  error: FileErrorCode | null;
  message: string;
};

/** Cache listings by (hostId, cwd, path). On back, show cached entries while refreshing. */
const listingCache = new Map<string, FileEntry[]>();

function cacheKey(hostId: string, cwd: string, path: string): string {
  return `${hostId}\u0000${cwd}\u0000${path}`;
}

/** Read-only directory navigation without creation, renaming or deletion. */
export default function FilesScreen() {
  const { t } = useTranslation();
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const locale = activeLocale();
  const params = useLocalSearchParams<{ hostId?: string; cwd?: string; path?: string }>();
  const hostId = typeof params.hostId === 'string' ? params.hostId : '';
  const cwd = typeof params.cwd === 'string' ? params.cwd : '';
  const initialPath = typeof params.path === 'string' && params.path ? params.path : DIRECTORY_ROOT;

  const [state, setState] = useState<ListingState>(() => ({
    path: initialPath,
    entries: listingCache.get(cacheKey(hostId, cwd, initialPath)) ?? [],
    now: 0,
    loading: true,
    error: null,
    message: '',
  }));
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const currentPath = state.path;
  useEffect(() => {
    if (!hostId || !cwd) return;
    let active = true;
    void paseoDataRuntime.listWorkspaceDirectory({ hostId, cwd, path: currentPath })
      .then((listing) => {
        if (!active) return;
        listingCache.set(cacheKey(hostId, cwd, currentPath), listing.entries);
        setState({ path: currentPath, entries: listing.entries, now: Date.now(), loading: false, error: null, message: '' });
      })
      .catch((error: unknown) => {
        if (!active) return;
        const message = error instanceof Error ? error.message : String(error ?? '');
        setState((current) => (current.path === currentPath
          ? { ...current, loading: false, error: fileErrorCode(message), message }
          : current));
      })
      .finally(() => {
        if (active) setRefreshing(false);
      });
    return () => {
      active = false;
    };
  }, [hostId, cwd, currentPath, attempt]);

  const navigate = (path: string) => {
    setQuery('');
    setState({
      path,
      entries: listingCache.get(cacheKey(hostId, cwd, path)) ?? [],
      now: Date.now(),
      loading: true,
      error: null,
      message: '',
    });
  };

  // Back moves up and exits at the root. Only intercept while focused,
  // as this screen stays mounted under previews and would consume their back presses.
  useFocusEffect(useCallback(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (currentPath === DIRECTORY_ROOT) return false;
      navigate(parentDirectory(currentPath));
      return true;
    });
    return () => subscription.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentPath, hostId, cwd]));

  const refresh = () => {
    setRefreshing(true);
    setAttempt((value) => value + 1);
  };

  const entries = useMemo(() => filterEntries(sortEntries(state.entries), query), [state.entries, query]);
  const trail = breadcrumbs(currentPath);
  const rootLabel = cwd ? (cwd.split(/[\\/]/).filter(Boolean).pop() ?? cwd) : t('files.title');

  return (
    <View style={[styles.root, { backgroundColor: c.bg }]}>
      <View style={[styles.header, { paddingTop: insets.top }]}>
        <Tap
          onPress={() => (currentPath === DIRECTORY_ROOT ? router.back() : navigate(parentDirectory(currentPath)))}
          style={styles.iconBtn}
          accessibilityLabel={t('common.back')}
        >
          <ArrowLeft size={22} color={c.text} strokeWidth={1.9} />
        </Tap>
        <Text numberOfLines={1} style={[type.title, styles.title, { color: c.text }]}>
          {rootLabel}
        </Text>
        <Tap
          onPress={refresh}
          style={styles.iconBtn}
          disabled={state.loading || refreshing}
          accessibilityLabel={t('files.refresh')}
        >
          {state.loading || refreshing ? <ActivityIndicator size="small" color={c.text} /> : <RefreshCw size={19} color={c.text} strokeWidth={1.9} />}
        </Tap>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.crumbBar} contentContainerStyle={styles.crumbs} keyboardShouldPersistTaps="handled">
        {trail.map((crumb, index) => (
          <View key={crumb.path} style={styles.crumbWrap}>
            {index > 0 ? <ChevronRight size={13} color={c.textTertiary} /> : null}
            <Tap
              onPress={() => navigate(crumb.path)}
              style={styles.crumb}
              disabled={crumb.path === currentPath}
            >
              <Text
                numberOfLines={1}
                style={[type.caption, { color: crumb.path === currentPath ? c.text : c.accent, fontWeight: crumb.path === currentPath ? '600' : '400' }]}
              >
                {index === 0 ? rootLabel : crumb.name}
              </Text>
            </Tap>
          </View>
        ))}
      </ScrollView>

      <View style={[styles.filterRow, { backgroundColor: c.elevated }]}>
        <Search size={15} color={c.textTertiary} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder={t('files.filter')}
          placeholderTextColor={c.textTertiary}
          autoCapitalize="none"
          autoCorrect={false}
          style={[type.bodySmall, styles.filterInput, { color: c.text }]}
          cursorColor={c.accent}
          selectionColor={c.selection}
          selectionHandleColor={c.accent}
        />
        {query ? (
          <Tap onPress={() => setQuery('')} hitSlop={10} accessibilityLabel={t('files.clearFilter')}>
            <X size={15} color={c.textTertiary} />
          </Tap>
        ) : null}
      </View>

      {state.error && state.entries.length === 0 ? (
        <View style={styles.center}>
          <Text style={[type.body, { color: c.danger, fontWeight: '600', textAlign: 'center' }]}>
            {t(`file.error.${state.error}` as 'file.error.unknown')}
          </Text>
          {state.message && state.error === 'unknown' ? (
            <Text selectable style={[type.caption, { color: c.textTertiary, textAlign: 'center' }]}>{state.message}</Text>
          ) : null}
          <Tap onPress={refresh} style={[styles.retry, { backgroundColor: c.ink }]}>
            <Text style={[type.body, { color: c.onInk, fontWeight: '600' }]}>{t('common.retry')}</Text>
          </Tap>
        </View>
      ) : (
        <FlashList
          data={entries}
          keyExtractor={(entry) => entry.path || entry.name}
          refreshing={refreshing}
          onRefresh={refresh}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.list}
          ListEmptyComponent={
            <View style={styles.empty}>
              <Text style={[type.bodySmall, { color: c.textTertiary }]}>
                {state.loading ? t('file.loading') : t('files.empty')}
              </Text>
            </View>
          }
          renderItem={({ item }) => (
            <EntryRow
              entry={item}
              onPress={() => {
                if (item.kind === 'directory') {
                  navigate(joinDirectory(currentPath, item.name));
                  return;
                }
                router.push({
                  pathname: '/file',
                  params: { hostId, cwd, path: item.path || joinDirectory(currentPath, item.name) },
                });
              }}
              meta={entryMeta(item, state.now, locale) || undefined}
            />
          )}
        />
      )}
    </View>
  );
}

const CODE_EXTENSIONS = new Set(['ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'json', 'py', 'rs', 'go', 'java', 'kt', 'swift', 'c', 'h', 'cpp', 'cs', 'rb', 'php', 'sh', 'css', 'scss', 'html', 'xml', 'yml', 'yaml', 'toml', 'sql']);
const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'heic', 'bmp']);
const ARCHIVE_EXTENSIONS = new Set(['zip', 'gz', 'tar', 'rar', '7z', 'apk', 'ipa', 'jar']);

type EntryIconKind = 'directory' | 'image' | 'archive' | 'code' | 'text';

const ENTRY_ICONS = {
  directory: Folder,
  image: FileImage,
  archive: FileArchive,
  code: FileCode,
  text: FileText,
} as const;

function entryIconKind(entry: FileEntry): EntryIconKind {
  if (entry.kind === 'directory') return 'directory';
  const extension = fileExtension(entry.name);
  if (IMAGE_EXTENSIONS.has(extension)) return 'image';
  if (ARCHIVE_EXTENSIONS.has(extension)) return 'archive';
  if (CODE_EXTENSIONS.has(extension)) return 'code';
  return 'text';
}

function EntryRow({ entry, meta, onPress }: { entry: FileEntry; meta?: string; onPress: () => void }) {
  const { c } = useTheme();
  const Icon = ENTRY_ICONS[entryIconKind(entry)];
  return (
    <Tap onPress={onPress} style={styles.row}>
      <Icon size={20} color={entry.kind === 'directory' ? c.accent : c.textSecondary} strokeWidth={1.7} />
      <View style={styles.rowText}>
        <Text numberOfLines={1} style={[type.body, { color: c.text }]}>{entry.name}</Text>
        {meta ? <Text numberOfLines={1} style={[type.caption, { color: c.textTertiary }]}>{meta}</Text> : null}
      </View>
      {entry.kind === 'directory' ? <ChevronRight size={16} color={c.textTertiary} /> : null}
    </Tap>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 6, paddingBottom: 4 },
  title: { flex: 1, fontWeight: '600', paddingHorizontal: 4 },
  iconBtn: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center' },
  // Horizontal ScrollViews default to flexGrow: 1 and take half the remaining vertical space.
  crumbBar: { flexGrow: 0 },
  crumbs: { alignItems: 'center', paddingHorizontal: 12, paddingBottom: 8, gap: 2 },
  crumbWrap: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  crumb: { paddingHorizontal: 4, paddingVertical: 4, maxWidth: 180 },
  filterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 16,
    marginBottom: 8,
    paddingHorizontal: 12,
    height: 40,
    borderRadius: 999,
  },
  filterInput: { flex: 1, paddingVertical: 0 },
  list: { paddingHorizontal: 8, paddingBottom: 32 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, paddingVertical: 11 },
  rowText: { flex: 1, gap: 1 },
  empty: { paddingTop: 48, alignItems: 'center' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, paddingHorizontal: 28, paddingBottom: 40 },
  retry: { height: 46, minWidth: 160, borderRadius: 999, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24 },
});
