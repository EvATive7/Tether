import Constants from 'expo-constants';
import { Linking } from 'react-native';

import { i18n } from '@/i18n';
import { toast } from '@/ui/Toast';
import { scheduleUpdateCheck } from './check';

export const appVersion = Constants.expoConfig?.version ?? '0.0.0';

export function openProjectLink(url: string) {
  void Linking.openURL(url).catch(() => toast(i18n.t('link.openFailed')));
}

export function checkOnStartup() {
  scheduleUpdateCheck(appVersion, ({ tag, url }) => {
    toast(i18n.t('about.available', { version: tag }), {
      label: i18n.t('about.view'),
      run: () => openProjectLink(url),
    });
  });
}
