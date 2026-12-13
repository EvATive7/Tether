import type { PairingConnectionErrorCode } from '@/paseo/connection-pool';
import type { CredentialVaultErrorCode } from '@/paseo/credentials';
import type { PairingErrorCode } from '@/paseo/pairing';
import type { WorkspaceErrorCode } from '@/paseo/workspace-directory';

import type { TranslationKey } from './keys';
import en from './locales/en.json';

/**
 * Every stable error code the data / pairing layer can produce. Errors carry these codes (never
 * translated text) and the UI maps them to `error.<code>` translation keys.
 */
export type ErrorCode =
  | WorkspaceErrorCode
  | PairingErrorCode
  | PairingConnectionErrorCode
  | CredentialVaultErrorCode
  | 'pairing_failed';

export function errorKey(code: ErrorCode): TranslationKey {
  return `error.${code}` as TranslationKey;
}

/**
 * Maps a thrown value to a code the UI can translate. Any error carrying a `code` that exists in the
 * locale resources qualifies; everything else returns null so callers can show a generic message.
 */
export function errorCodeOf(error: unknown): ErrorCode | null {
  if (!error || typeof error !== 'object') return null;
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' && Object.hasOwn(en.error, code) ? (code as ErrorCode) : null;
}
