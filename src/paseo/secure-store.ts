import * as SecureStore from 'expo-secure-store';

import {
  ClientIdentityStore,
  CredentialVault,
  CredentialVaultError,
  type SecureKeyValueStore,
} from './credentials';

const OPTIONS: SecureStore.SecureStoreOptions = {
  keychainService: 'tether.paseo.credentials.v1',
  requireAuthentication: false,
};

let availability: Promise<void> | null = null;

async function requireSecureStore(): Promise<void> {
  availability ??= SecureStore.isAvailableAsync().then((available) => {
    if (!available) throw new CredentialVaultError('storage_unavailable');
  });
  return availability;
}

export const expoSecureKeyValueStore: SecureKeyValueStore = {
  async getItem(key) {
    await requireSecureStore();
    return SecureStore.getItemAsync(key, OPTIONS);
  },
  async setItem(key, value) {
    await requireSecureStore();
    await SecureStore.setItemAsync(key, value, OPTIONS);
  },
  async deleteItem(key) {
    await requireSecureStore();
    await SecureStore.deleteItemAsync(key, OPTIONS);
  },
};

const randomId = () => globalThis.crypto.randomUUID();

export const credentialVault = new CredentialVault(expoSecureKeyValueStore, randomId);
export const clientIdentityStore = new ClientIdentityStore(expoSecureKeyValueStore, randomId);
