import { useFocusEffect } from 'expo-router';
import { useCallback, useLayoutEffect, useRef } from 'react';
import { BackHandler } from 'react-native';
import { useTranslation } from 'react-i18next';

import { ChatScreen } from '@/shell/ChatScreen';
import { DrawerContent } from '@/shell/DrawerContent';
import { DrawerShell, useDrawer } from '@/shell/DrawerShell';
import { handleExitBackPress, shouldDeferExitBackPress, type ExitConfirmationState } from '@/shell/exit-confirmation';
import { toast } from '@/ui/Toast';
import { hasVisibleSheet } from '@/ui/Sheet';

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
  const drawerIsOpen = useRef(drawer.isOpen);

  useLayoutEffect(() => {
    drawerIsOpen.current = drawer.isOpen;
  }, [drawer.isOpen]);

  useFocusEffect(
    useCallback(() => {
      lastPressAt.current = null;
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        if (shouldDeferExitBackPress(drawerIsOpen.current, hasVisibleSheet())) {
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
    }, [t]),
  );

  return <ChatScreen onOpenDrawer={drawer.open} />;
}
