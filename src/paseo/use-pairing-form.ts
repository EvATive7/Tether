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

type ConnectOptions = {
  /** 默认用输入框里的密码；打开 Sheet 时的自动探测显式传空密码。 */
  password?: string;
  allowConnectionChange?: boolean;
  /** 打开 Sheet 后的首次自动探测：电脑要求密码是预期结果，不算错误。 */
  auto?: boolean;
};

/**
 * 配对链接里既没有主机名，也不说明电脑是否需要密码，所以 Sheet 一打开就静默探测一次：
 * 只有 `hello.rejected` 才能告诉我们该显示密码框、还是只显示重试。
 */
export function usePairingForm({ visible, link, onClose, onSuccess }: PairingFormOptions) {
  const { t } = useTranslation();
  const [password, setPassword] = useState('');
  const [passwordRequired, setPasswordRequired] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<ErrorCode | null>(null);
  const attempt = useRef(0);
  const controller = useRef<AbortController | null>(null);
  const busy = useRef(false);
  const probedLink = useRef<string | null>(null);

  // 函数声明（而非 useCallback）：Alert 的“仍然替换”要再次调用它自己。
  async function connect({
    password: submitted = password,
    allowConnectionChange = false,
    auto = false,
  }: ConnectOptions = {}) {
    if (!link || busy.current) return;
    busy.current = true;
    const currentAttempt = ++attempt.current;
    const nextController = new AbortController();
    controller.current = nextController;
    setSaving(true);
    setFailure(null);
    try {
      await connectionPool.pair(
        {
          link,
          ...(submitted ? { password: submitted } : {}),
          ...(allowConnectionChange ? { allowConnectionChange: true } : {}),
        },
        { signal: nextController.signal },
      );
      if (attempt.current !== currentAttempt || nextController.signal.aborted) return;
      onSuccess?.();
    } catch (error) {
      if (attempt.current !== currentAttempt || nextController.signal.aborted || isAbortError(error)) return;
      if (error instanceof CredentialVaultError && error.code === 'confirmation_required') {
        Alert.alert(
          t('pairing.securityChangedTitle'),
          t('pairing.securityChangedBody'),
          [
            { text: t('common.cancel'), style: 'cancel' },
            {
              text: t('pairing.securityChangedConfirm'),
              style: 'destructive',
              onPress: () => void connect({ password: submitted, allowConnectionChange: true }),
            },
          ],
        );
        return;
      }
      if (
        error instanceof PairingConnectionError &&
        (error.code === 'password_required' || error.code === 'incorrect_password')
      ) {
        setPasswordRequired(true);
        // 自动探测不带密码，电脑要密码是预期结果：只弹密码框，不报错、不震动。
        if (auto && error.code === 'password_required') return;
      }
      setFailure(errorCodeOf(error) ?? 'pairing_failed');
      haptic.reject();
    } finally {
      busy.current = false;
      if (controller.current === nextController) controller.current = null;
      if (attempt.current === currentAttempt) setSaving(false);
    }
  }

  // 每次打开（或换一个链接）重新探测一次；关闭时清空状态，下次打开从头开始。
  useEffect(() => {
    if (!visible) {
      probedLink.current = null;
      return;
    }
    if (!link || probedLink.current === link) return;
    probedLink.current = link;
    setPassword('');
    setPasswordRequired(false);
    setFailure(null);
    void connect({ password: '', auto: true });
    // 只在打开或换链接时探测；`connect` 每次渲染都是新的，不应触发重新探测。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, link]);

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

  const retry = () => void connect({ password });

  return {
    password,
    setPassword,
    passwordRequired,
    saving,
    errorMessage: failure ? t(errorKey(failure)) : null,
    connect,
    retry,
    cancel,
  };
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}
