import { useTranslation } from 'react-i18next';

import { useApp } from '@/store/app';

export function useContextLabel() {
  const { t } = useTranslation();
  const host = useApp((s) => s.hosts.find((h) => h.id === s.hostId));
  const ws = useApp((s) => s.workspaces.find((w) => w.id === s.workspaceByHost[s.hostId]));
  if (!host) return { host, ws, label: t('host.notConnected') };
  const name = host.name || t('host.default');
  return { host, ws, label: ws ? `${name} · ${ws.name}` : name };
}
