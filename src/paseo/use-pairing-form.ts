import { Alert } from 'react-native';
import { useEffect, useRef, useState } from 'react';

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
  const [name, setName] = useState('新电脑');
  const [password, setPassword] = useState('');
  const [passwordRequired, setPasswordRequired] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const attempt = useRef(0);
  const controller = useRef<AbortController | null>(null);
  const wasVisible = useRef(false);

  useEffect(() => {
    if (visible && !wasVisible.current) {
      setName('新电脑');
      setPassword('');
      setPasswordRequired(false);
      setSaving(false);
      setErrorMessage(null);
    }
    wasVisible.current = visible;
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
    setErrorMessage(null);
    try {
      await connectionPool.pair(
        {
          link,
          displayName: name.trim() || '新电脑',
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
          '安全信息已变化',
          '这台电脑的加密密钥或中继地址与之前保存的不一致。请只在你确认电脑已重新配对时继续。',
          [
            { text: '取消', style: 'cancel' },
            { text: '确认并替换', style: 'destructive', onPress: () => void save(true) },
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
      setErrorMessage(error instanceof Error ? error.message : '无法添加这台电脑');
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
    errorMessage,
    save,
    cancel,
  };
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}
