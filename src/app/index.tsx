import { useFocusEffect } from 'expo-router';
import { useCallback, useRef } from 'react';
import { BackHandler } from 'react-native';
import { useTranslation } from 'react-i18next';

import { ChatScreen } from '@/shell/ChatScreen';
import { DrawerContent } from '@/shell/DrawerContent';
import { DrawerShell, useDrawer } from '@/shell/DrawerShell';
import { handleExitBackPress, type ExitConfirmationState } from '@/shell/exit-confirmation';
import { toast } from '@/ui/Toast';

export default function Home() {
  return (
    <DrawerShell drawer={<DrawerContent />}>
      <Main />
    </DrawerShell>
  );
}

function Main() {
  const drawer = useDrawer();
  const { t } = useTranslation();
  const lastPressAt = useRef<ExitConfirmationState>(null);

  useFocusEffect(
    useCallback(() => {
      lastPressAt.current = null;
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        if (drawer.isOpen) {
          lastPressAt.current = null;
          return false;
        }

        const result = handleExitBackPress(lastPressAt.current, Date.now());
        lastPressAt.current = result.lastPressAt;
        if (result.showToast) toast(t('common.pressBackAgainToExit'));
        return !result.allowExit;
      });
      return () => {
        lastPressAt.current = null;
        subscription.remove();
      };
    }, [drawer.isOpen, t]),
  );

  return <ChatScreen onOpenDrawer={drawer.open} />;
}
