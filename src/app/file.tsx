import { FlashList } from '@shopify/flash-list';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import ArrowLeft from 'lucide-react-native/icons/arrow-left';
import Download from 'lucide-react-native/icons/download';
import FileText from 'lucide-react-native/icons/file-text';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Markdown } from '@/chat/Markdown';
import { openSelectTextDraft } from '@/chat/select-text';
import { formatRelativeTime } from '@/i18n/time';
import {
  FILE_DOWNLOAD_MAX_BYTES,
  fileErrorCode,
  fileNameOf,
  fileViewMode,
  formatBytes,
  splitLines,
  type FileErrorCode,
  type FileViewMode,
} from '@/files/format';
import { shareFile, writeSharedFile } from '@/files/local-file';
import { paseoDataRuntime, type WorkspaceFileRead } from '@/paseo/data-runtime';
import { font, radius, type, useTheme } from '@/theme';
import { activeLocale } from '@/i18n';
import { haptic } from '@/ui/haptics';
import { Tap } from '@/ui/Tap';
import { toast } from '@/ui/Toast';

type LoadState =
  | { status: 'loading' }
  | { status: 'ready'; file: WorkspaceFileRead; mode: FileViewMode; text: string; imageUri: string | null; modified: string }
  | { status: 'too_large' }
  | { status: 'error'; code: FileErrorCode; message: string };

const GUTTER_WIDTH = 46;

/** Preview or download by hostId, cwd, relative or absolute path and optional one-based line. */
export default function FileScreen() {
  const { t } = useTranslation();
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const locale = activeLocale();
  const params = useLocalSearchParams<{ hostId?: string; cwd?: string; path?: string; line?: string }>();
  const hostId = typeof params.hostId === 'string' ? params.hostId : '';
  const cwd = typeof params.cwd === 'string' ? params.cwd : '';
  const path = typeof params.path === 'string' ? params.path : '';
  const line = Number(params.line) > 0 ? Math.round(Number(params.line)) : undefined;

  const target = useMemo(() => ({ hostId, cwd, path }), [hostId, cwd, path]);
  const [state, setState] = useState<LoadState>(() => (hostId && cwd && path ? { status: 'loading' } : { status: 'error', code: 'unknown', message: '' }));
  const [attempt, setAttempt] = useState(0);
  const [raw, setRaw] = useState(false);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    if (!hostId || !cwd || !path) return;
    let active = true;
    void paseoDataRuntime.readWorkspaceFile(target)
      .then(async (file) => {
        if (!active) return;
        const mode = fileViewMode({ kind: file.kind, path, size: file.size });
        const text = mode === 'text' || mode === 'markdown' ? new TextDecoder().decode(file.bytes) : '';
        const imageUri = mode === 'image' ? await writeSharedFile(fileNameOf(path), file.bytes) : null;
        if (!active) return;
        setState({
          status: 'ready',
          file,
          mode,
          text,
          imageUri,
          modified: formatRelativeTime(file.modifiedAt, Date.now(), locale),
        });
      })
      .catch((error: unknown) => {
        if (!active) return;
        const message = error instanceof Error ? error.message : String(error ?? '');
        const code = fileErrorCode(message);
        setState(code === 'too_large' ? { status: 'too_large' } : { status: 'error', code, message });
      });
    return () => {
      active = false;
    };
  }, [target, hostId, cwd, path, attempt, locale]);

  const retry = () => {
    setState({ status: 'loading' });
    setAttempt((value) => value + 1);
  };

  const ready = state.status === 'ready' ? state : null;
  const name = fileNameOf(path);

  const download = async () => {
    if (downloading) return;
    setDownloading(true);
    try {
      // Reuse preview bytes unless preview failed, e.g. for large files.
      const bytes = ready && ready.file.size <= FILE_DOWNLOAD_MAX_BYTES
        ? ready.file.bytes
        : (await paseoDataRuntime.readWorkspaceFile(target, FILE_DOWNLOAD_MAX_BYTES, 120_000)).bytes;
      await shareFile(name, bytes, ready?.file.mime ?? '');
      haptic.confirm();
    } catch (error) {
      const code = fileErrorCode(error instanceof Error ? error.message : '');
      toast(code === 'unknown' ? t('file.downloadFailed') : t(`file.error.${code}` as 'file.error.unknown'));
    } finally {
      setDownloading(false);
    }
  };

  return (
    <View style={[styles.root, { backgroundColor: c.bg }]}>
      <View style={[styles.header, { paddingTop: insets.top }]}>
        <Tap onPress={() => router.back()} style={styles.iconBtn} accessibilityLabel={t('common.back')}>
          <ArrowLeft size={22} color={c.text} strokeWidth={1.9} />
        </Tap>
        <View style={styles.headerText}>
          <Text numberOfLines={1} style={[type.title, { color: c.text, fontWeight: '600' }]}>{name}</Text>
          <Text numberOfLines={1} style={[type.caption, { color: c.textTertiary }]}>{path}</Text>
        </View>
        {ready?.mode === 'markdown' || ready?.mode === 'text' ? (
          ready.mode === 'markdown' ? (
            <Tap onPress={() => setRaw((value) => !value)} style={styles.textBtn} accessibilityLabel={t('file.toggleSource')}>
              <Text style={[type.caption, { color: c.accent, fontWeight: '600' }]}>
                {raw ? t('file.markdown') : t('file.source')}
              </Text>
            </Tap>
          ) : (
            <Tap
              onPress={() => openSelectTextDraft({ text: ready.text, mono: true })}
              style={styles.textBtn}
              accessibilityLabel={t('chat.selectText')}
            >
              <Text style={[type.caption, { color: c.accent, fontWeight: '600' }]}>{t('file.selectAll')}</Text>
            </Tap>
          )
        ) : null}
        <Tap
          onPress={() => void download()}
          style={styles.iconBtn}
          disabled={downloading}
          accessibilityLabel={t('file.download')}
        >
          {downloading ? <ActivityIndicator size="small" color={c.text} /> : <Download size={20} color={c.text} strokeWidth={1.9} />}
        </Tap>
      </View>

      {state.status === 'loading' ? (
        <View style={styles.center}>
          <ActivityIndicator color={c.textTertiary} />
          <Text style={[type.bodySmall, { color: c.textTertiary }]}>{t('file.loading')}</Text>
        </View>
      ) : null}

      {state.status === 'error' ? (
        <View style={styles.center}>
          <Text style={[type.body, { color: c.danger, fontWeight: '600', textAlign: 'center' }]}>
            {t(`file.error.${state.code}` as 'file.error.unknown')}
          </Text>
          {state.message && state.code === 'unknown' ? (
            <Text selectable style={[type.caption, { color: c.textTertiary, textAlign: 'center' }]}>{state.message}</Text>
          ) : null}
          <Tap onPress={retry} style={[styles.primary, { backgroundColor: c.ink }]}>
            <Text style={[type.body, { color: c.onInk, fontWeight: '600' }]}>{t('common.retry')}</Text>
          </Tap>
        </View>
      ) : null}

      {state.status === 'too_large' ? (
        <View style={styles.center}>
          <Text style={[type.body, { color: c.text, fontWeight: '600', textAlign: 'center' }]}>{t('file.tooLargeTitle')}</Text>
          <Text style={[type.bodySmall, { color: c.textSecondary, textAlign: 'center' }]}>{t('file.tooLargeBody')}</Text>
          <Tap onPress={() => void download()} style={[styles.primary, { backgroundColor: c.ink }]}>
            <Text style={[type.body, { color: c.onInk, fontWeight: '600' }]}>{t('file.download')}</Text>
          </Tap>
        </View>
      ) : null}

      {ready ? (
        <View style={styles.body}>
          {ready.mode === 'image' ? (
            ready.imageUri ? (
              <Tap onPress={() => router.push({ pathname: '/viewer', params: { uri: ready.imageUri! } })} style={styles.imageWrap}>
                <Image source={{ uri: ready.imageUri }} style={styles.image} contentFit="contain" />
              </Tap>
            ) : (
              <View style={styles.center}>
                <Text style={[type.bodySmall, { color: c.textTertiary }]}>{t('file.error.unknown')}</Text>
              </View>
            )
          ) : null}

          {ready.mode === 'binary' ? (
            <View style={styles.center}>
              <FileText size={40} color={c.textTertiary} strokeWidth={1.5} />
              <Text numberOfLines={2} style={[type.body, { color: c.text, fontWeight: '600', textAlign: 'center' }]}>{name}</Text>
              <Meta label={t('file.size')} value={formatBytes(ready.file.size, locale)} />
              <Meta label={t('file.modified')} value={ready.modified} />
              <Meta label={t('file.mime')} value={ready.file.mime || t('file.unknownMime')} />
              <Tap onPress={() => void download()} style={[styles.primary, { backgroundColor: c.ink }]}>
                <Text style={[type.body, { color: c.onInk, fontWeight: '600' }]}>{t('file.download')}</Text>
              </Tap>
            </View>
          ) : null}

          {ready.mode === 'markdown' && !raw ? (
            // Use gesture-handler for vertical scrolling alongside horizontal code blocks.
            <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: insets.bottom + 24 }}>
              <Markdown text={ready.text} />
            </ScrollView>
          ) : null}

          {ready.mode === 'text' || (ready.mode === 'markdown' && raw) ? (
            <TextFile content={ready.text} line={line} />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

function Meta({ label, value }: { label: string; value: string }) {
  const { c } = useTheme();
  if (!value) return null;
  return (
    <Text style={[type.caption, { color: c.textSecondary, textAlign: 'center' }]}>
      {label}: {value}
    </Text>
  );
}

/** Virtualize by line to avoid a giant Text node for long files. */
function TextFile({ content, line }: { content: string; line?: number }) {
  const { c } = useTheme();
  const lines = useMemo(() => splitLines(content), [content]);
  const initialIndex = line === undefined ? undefined : Math.min(Math.max(0, line - 3), Math.max(0, lines.length - 1));
  return (
    <FlashList
      data={lines}
      keyExtractor={(_, index) => String(index)}
      contentContainerStyle={styles.lines}
      initialScrollIndex={initialIndex}
      keyboardShouldPersistTaps="handled"
      renderItem={({ item, index }) => {
        const highlighted = line !== undefined && index + 1 === line;
        return (
          <View style={[styles.lineRow, highlighted && { backgroundColor: c.warnSoft }]}>
            <Text style={[type.code, styles.gutter, { color: c.textTertiary, fontFamily: font.mono }]}>{index + 1}</Text>
            <Text
              selectable
              selectionColor={c.codeSelection}
              style={[type.code, { color: c.text, fontFamily: font.mono, flex: 1 }]}
            >
              {item === '' ? ' ' : item}
            </Text>
          </View>
        );
      }}
    />
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 6, paddingBottom: 6 },
  headerText: { flex: 1, paddingHorizontal: 4 },
  iconBtn: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center' },
  textBtn: { paddingHorizontal: 8, paddingVertical: 6 },
  // Pad content to keep the scrollbar at the screen edge.
  body: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, paddingHorizontal: 28, paddingBottom: 40 },
  imageWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  image: { width: '100%', height: '100%' },
  primary: { height: 46, minWidth: 160, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24 },
  lines: { paddingHorizontal: 16, paddingBottom: 24 },
  lineRow: { flexDirection: 'row', alignItems: 'flex-start' },
  gutter: { width: GUTTER_WIDTH, textAlign: 'right', paddingRight: 10, opacity: 0.7 },
});
