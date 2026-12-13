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
  /** Use the entered password by default and explicitly pass an empty one for initial probes. */
  password?: string;
  allowConnectionChange?: boolean;
  /** A password challenge during the initial probe is expected. */
  auto?: boolean;
};

/**
 * Pairing links omit hostnames and password requirements. Probe silently when the sheet opens.
 * Only hello.rejected tells us whether to request a password or offer a retry.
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

  // Use a function declaration so the replacement alert can retry recursively.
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
        // A password challenge on a passwordless probe reveals the field without errors or haptics.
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

  // Probe on open or link change. Clear state on close for the next attempt.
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
    // Ignore connect identity changes on render to avoid repeat probes.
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
