import { Alert } from 'react-native';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { errorCodeOf, errorKey, type ErrorCode } from '@/i18n/errors';
import { haptic } from '@/ui/haptics';

import { CredentialVaultError } from './credentials';
import { PairingConnectionError } from './connection-pool';
import { connectionPool } from './runtime';

export type PairingFormOptions = {
  visible: boolean;
  link: string | null;
  onClose: () => void;
  onSuccess?: () => void;
};

export function usePairingForm({ visible, link, onClose, onSuccess }: PairingFormOptions) {
  const { t } = useTranslation();
  const [name, setName] = useState(() => t('pairing.defaultName'));
  const [password, setPassword] = useState('');
  const [passwordRequired, setPasswordRequired] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<ErrorCode | null>(null);
  const attempt = useRef(0);
  const controller = useRef<AbortController | null>(null);
  const wasVisible = useRef(false);

  useEffect(() => {
    if (visible && !wasVisible.current) {
      setName(t('pairing.defaultName'));
      setPassword('');
      setPasswordRequired(false);
      setSaving(false);
      setFailure(null);
    }
    wasVisible.current = visible;
    // 只在打开时重置；语言变化不需要清空用户输入
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  useEffect(() => () => {
    attempt.current += 1;
    controller.current?.abort();
  }, []);

  const cancel = () => {
    attempt.current += 1;
    controller.current?.abort();
    controller.current = null;
    setSaving(false);
    onClose();
  };

  const save = async (allowConnectionChange = false) => {
    if (!link || saving) return;
    const currentAttempt = ++attempt.current;
    const nextController = new AbortController();
    controller.current = nextController;
    setSaving(true);
    setFailure(null);
    try {
      await connectionPool.pair(
        {
          link,
          displayName: name.trim() || t('pairing.defaultName'),
          ...(password ? { password } : {}),
          ...(allowConnectionChange ? { allowConnectionChange: true } : {}),
        },
        { signal: nextController.signal },
      );
      if (attempt.current !== currentAttempt || nextController.signal.aborted) return;
      onSuccess?.();
    } catch (error) {
      if (attempt.current !== currentAttempt || nextController.signal.aborted || isAbortError(error)) return;
      if (error instanceof CredentialVaultError && error.code === 'confirmation_required') {
        setSaving(false);
        Alert.alert(
          t('pairing.securityChangedTitle'),
          t('pairing.securityChangedBody'),
          [
            { text: t('common.cancel'), style: 'cancel' },
            { text: t('pairing.securityChangedConfirm'), style: 'destructive', onPress: () => void save(true) },
          ],
        );
        return;
      }
      if (
        error instanceof PairingConnectionError &&
        (error.code === 'password_required' || error.code === 'incorrect_password')
      ) {
        setPasswordRequired(true);
      }
      setFailure(errorCodeOf(error) ?? 'pairing_failed');
      haptic.warn();
    } finally {
      if (controller.current === nextController) controller.current = null;
      if (attempt.current === currentAttempt) setSaving(false);
    }
  };

  return {
    name,
    setName,
    password,
    setPassword,
    passwordRequired,
    saving,
    errorMessage: failure ? t(errorKey(failure)) : null,
    save,
    cancel,
  };
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}
