import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { paseoDataRuntime } from '@/paseo/data-runtime';
import { haptic } from '@/ui/haptics';
import { toast } from '@/ui/Toast';
import { scheduleUndoableAction, type UndoableAction } from '@/ui/undoable-action';

const ARCHIVE_COMMIT_DELAY_MS = 4_200;

export function useArchiveConversation() {
  const { t } = useTranslation();
  const pendingArchive = useRef<UndoableAction | null>(null);

  useEffect(() => () => {
    const action = pendingArchive.current;
    pendingArchive.current = null;
    action?.commitNow();
  }, []);

  return (id: string) => {
    const conversation = paseoDataRuntime.beginArchiveConversation(id);
    if (!conversation) return;
    pendingArchive.current?.commitNow();
    let action: UndoableAction;
    action = scheduleUndoableAction(conversation, {
      delayMs: ARCHIVE_COMMIT_DELAY_MS,
      onCommit: async (value) => {
        if (pendingArchive.current === action) pendingArchive.current = null;
        try {
          await paseoDataRuntime.commitArchiveConversation(value);
          haptic.confirm();
        } catch {
          toast(t('drawer.archiveFailed'));
        }
      },
      onUndo: (value) => {
        if (pendingArchive.current === action) pendingArchive.current = null;
        paseoDataRuntime.restoreArchivedConversation(value);
      },
    });
    pendingArchive.current = action;
    toast(t('drawer.archivedUndo'), { label: t('common.undo'), run: () => { action.undo(); } });
  };
}
