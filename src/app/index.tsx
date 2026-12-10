import { ChatScreen } from '@/shell/ChatScreen';
import { DrawerContent } from '@/shell/DrawerContent';
import { DrawerShell, useDrawer } from '@/shell/DrawerShell';

export default function Home() {
  return (
    <DrawerShell drawer={<DrawerContent />}>
      <Main />
    </DrawerShell>
  );
}

function Main() {
  const drawer = useDrawer();
  return <ChatScreen onOpenDrawer={drawer.open} />;
}
