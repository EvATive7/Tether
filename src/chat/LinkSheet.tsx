import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Linking, StyleSheet, Text, View } from 'react-native';
import { create } from 'zustand';

import { useApp } from '@/store/app';
import { font, radius, type, useTheme } from '@/theme';
import { haptic } from '@/ui/haptics';
import { Sheet } from '@/ui/Sheet';
import { Tap } from '@/ui/Tap';
import { toast } from '@/ui/Toast';
import { classifyLink, toRequestPath, type ClassifiedLink } from './links';

/** Workspace context for previews, passed explicitly by Markdown on the file screen. */
export type LinkContext = { hostId: string; cwd: string };

type LinkSheetState = {
  visible: boolean;
  link: ClassifiedLink | null;
  context: LinkContext | null;
  show: (link: ClassifiedLink, context: LinkContext | null) => void;
  hide: () => void;
};

const useLinkSheet = create<LinkSheetState>((set) => ({
  visible: false,
  link: null,
  context: null,
  show: (link, context) => set({ visible: true, link, context }),
  hide: () => set({ visible: false }),
}));

/** Host and workspace root of the open session. */
export function activeLinkContext(): LinkContext | null {
  const state = useApp.getState();
  const conversation = state.activeId ? state.conversations[state.activeId] : undefined;
  if (!conversation) return null;
  const workspace = state.workspaces.find((entry) => entry.id === conversation.workspaceId);
  const cwd = workspace?.path;
  return cwd ? { hostId: conversation.hostId, cwd } : null;
}

/** Confirm Markdown links and paths before opening files in the viewer. */
export function openLink(href: string, context?: LinkContext): void {
  useLinkSheet.getState().show(classifyLink(href), context ?? activeLinkContext());
}

/**
 * Open a path relative to cwd or an absolute path outside it.
 * Expo generates route types in .expo/types/router.d.ts.
 */
export function openFile(target: LinkContext & { path: string; line?: number }): void {
  const route = {
    pathname: '/file' as const,
    params: {
      hostId: target.hostId,
      cwd: target.cwd,
      path: target.path,
      ...(target.line === undefined ? {} : { line: String(target.line) }),
    },
  };
  router.push(route);
}

/** Mount a single global link confirmation sheet in the root layout. */
export function LinkSheetHost() {
  const { t } = useTranslation();
  const { c } = useTheme();
  const visible = useLinkSheet((s) => s.visible);
  const link = useLinkSheet((s) => s.link);
  const context = useLinkSheet((s) => s.context);
  const hide = useLinkSheet((s) => s.hide);
  if (!link) return null;

  const close = () => hide();
  const openable = link.kind !== 'blocked';
  const copyText = link.kind === 'file' ? (link.path ?? link.href) : link.href;

  const open = () => {
    if (link.kind === 'web' || link.kind === 'mail') {
      hide();
      void Linking.openURL(link.href).catch(() => toast(t('link.openFailed')));
      return;
    }
    if (link.kind !== 'file') return;
    if (!context) {
      toast(t('link.needsConversation'));
      return;
    }
    hide();
    openFile({
      hostId: context.hostId,
      cwd: context.cwd,
      path: toRequestPath(context.cwd, link.path ?? link.href),
      ...(link.line === undefined ? {} : { line: link.line }),
    });
  };

  const copy = () => {
    hide();
    void Clipboard.setStringAsync(copyText)
      .then((copied) => {
        if (!copied) return toast(t('common.copyFailed'));
        haptic.confirm();
        toast(t('common.copied'));
      })
      .catch(() => toast(t('common.copyFailed')));
  };

  const title = link.kind === 'file'
    ? t('link.fileTitle')
    : link.kind === 'blocked'
      ? t('link.blockedTitle')
      : t('link.webTitle');

  return (
    <Sheet visible={visible} onClose={close} title={title}>
      <View style={styles.body}>
        {link.kind === 'blocked' ? (
          <Text style={[type.bodySmall, { color: c.danger, textAlign: 'center' }]}>
            {t('link.blockedBody', { scheme: link.scheme ?? '' })}
          </Text>
        ) : null}
        {link.host ? (
          <Text style={[type.bodySmall, styles.host, { color: c.warn }]}>
            {t('link.hostNotice', { host: link.host })}
          </Text>
        ) : null}
        <View style={[styles.urlBox, { backgroundColor: c.elevated }]}>
          <Text selectable selectionColor={c.selection} style={[type.bodySmall, styles.url, { color: c.text }]}>
            {link.kind === 'file' && link.path ? link.path : link.href}
          </Text>
        </View>
        {openable ? (
          <Tap onPress={open} style={[styles.primary, { backgroundColor: c.ink }]}>
            <Text style={[type.body, { color: c.onInk, fontWeight: '600' }]}>{t('link.open')}</Text>
          </Tap>
        ) : null}
        <Tap onPress={copy} style={[styles.primary, { backgroundColor: c.elevated }]}>
          <Text style={[type.body, { color: c.text, fontWeight: '600' }]}>
            {link.kind === 'file' ? t('link.copyPath') : t('link.copyLink')}
          </Text>
        </Tap>
        <Tap onPress={close} style={[styles.primary, { backgroundColor: 'transparent' }]}>
          <Text style={[type.body, { color: c.textSecondary }]}>{t('common.cancel')}</Text>
        </Tap>
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  body: { gap: 10, paddingHorizontal: 4, paddingBottom: 4 },
  host: { fontWeight: '700', textAlign: 'center' },
  urlBox: { borderRadius: radius.md, paddingHorizontal: 14, paddingVertical: 12 },
  url: { fontFamily: font.mono },
  primary: { height: 48, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
});
