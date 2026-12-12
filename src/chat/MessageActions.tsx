import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import Copy from 'lucide-react-native/icons/copy';
import TextSelect from 'lucide-react-native/icons/text-select';
import { useTranslation } from 'react-i18next';

import { haptic } from '@/ui/haptics';
import { Sheet } from '@/ui/Sheet';
import { SheetRow } from '@/ui/SheetRow';
import { toast } from '@/ui/Toast';

type Props = {
  visible: boolean;
  onClose: () => void;
  conversationId?: string;
  itemId?: string;
  text: string;
};

/** 长按消息弹出的菜单：复制全文 + 进入可任意框选的选择文本页。 */
export function MessageActions({ visible, onClose, conversationId, itemId, text }: Props) {
  const { t } = useTranslation();
  const canSelect = !!conversationId && !!itemId;
  return (
    <Sheet visible={visible} onClose={onClose} title={t('chat.messageActions')}>
      <SheetRow
        icon={Copy}
        label={t('chat.copyAll')}
        onPress={() => {
          onClose();
          void Clipboard.setStringAsync(text)
            .then(() => {
              haptic.light();
              toast(t('common.copied'));
            })
            .catch(() => toast(t('common.copyFailed')));
        }}
      />
      {canSelect ? (
        <SheetRow
          icon={TextSelect}
          label={t('chat.selectText')}
          onPress={() => {
            onClose();
            router.push({ pathname: '/select-text', params: { conversationId, itemId } });
          }}
        />
      ) : null}
    </Sheet>
  );
}

/** 打开选择文本页；长文本只通过 id 中转，不进 URL 参数。 */
export function openSelectText(conversationId: string | undefined, itemIds: readonly string[]): void {
  if (!conversationId || itemIds.length === 0) return;
  router.push({ pathname: '/select-text', params: { conversationId, itemId: itemIds.join(',') } });
}
