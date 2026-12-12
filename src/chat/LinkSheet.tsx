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
import { classifyLink, type ClassifiedLink } from './links';

/** 文件查看页需要的工作区上下文；Markdown 在文件页里渲染时显式传进来。 */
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

/** 当前打开会话所在工作区的宿主与根目录。 */
export function activeLinkContext(): LinkContext | null {
  const state = useApp.getState();
  const conversation = state.activeId ? state.conversations[state.activeId] : undefined;
  if (!conversation) return null;
  const workspace = state.workspaces.find((entry) => entry.id === conversation.workspaceId);
  const cwd = workspace?.path;
  return cwd ? { hostId: conversation.hostId, cwd } : null;
}

/** 点 Markdown 里的链接 / 路径：先弹确认面板，文件路径再由面板跳到查看页。 */
export function openLink(href: string, context?: LinkContext): void {
  useLinkSheet.getState().show(classifyLink(href), context ?? activeLinkContext());
}

/**
 * 打开文件查看页；`path` 是相对 cwd 的路径或 cwd 之外的绝对路径。
 * 路由类型由 Expo 生成（`.expo/types/router.d.ts`）。
 */
export function openFile(target: LinkContext & { path: string; line?: number }): void {
  const route = {
    pathname: '/file',
    params: {
      hostId: target.hostId,
      cwd: target.cwd,
      path: target.path,
      ...(target.line === undefined ? {} : { line: String(target.line) }),
    },
  };
  // 路由类型由 Expo 生成；`/file` 页面在文件查看功能落地后由 .expo/types 补上，届时可以去掉断言。
  router.push(route as never);
}

/** 挂在根布局上：链接确认面板全局只有一个。 */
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
    const path = link.path ?? link.href;
    openFile({
      hostId: context.hostId,
      cwd: context.cwd,
      path,
      ...(link.line === undefined ? {} : { line: link.line }),
    });
  };

  const copy = () => {
    hide();
    void Clipboard.setStringAsync(copyText)
      .then(() => {
        haptic.light();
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
          <Tap haptics="light" onPress={open} style={[styles.primary, { backgroundColor: c.ink }]}>
            <Text style={[type.body, { color: c.onInk, fontWeight: '600' }]}>{t('link.open')}</Text>
          </Tap>
        ) : null}
        <Tap haptics="tap" onPress={copy} style={[styles.primary, { backgroundColor: c.elevated }]}>
          <Text style={[type.body, { color: c.text, fontWeight: '600' }]}>
            {link.kind === 'file' ? t('link.copyPath') : t('link.copyLink')}
          </Text>
        </Tap>
        <Tap haptics="tap" onPress={close} style={[styles.primary, { backgroundColor: 'transparent' }]}>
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
