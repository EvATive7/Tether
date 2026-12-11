import { credentialVault, clientIdentityStore } from './secure-store';
import { buildAppVersion, buildHelloClientInfo } from './client-info';
import { PaseoConnectionPool } from './connection-pool';
import { createMobileDaemonClient } from './sdk';

const GLOBAL_KEY = '__tetherPaseoConnectionPoolV1';
const root = globalThis as typeof globalThis & Record<string, unknown>;
const existing = root[GLOBAL_KEY];
const reusable =
  existing &&
  typeof existing === 'object' &&
  'start' in existing &&
  typeof existing.start === 'function' &&
  'getSnapshot' in existing &&
  typeof existing.getSnapshot === 'function'
    ? (existing as PaseoConnectionPool)
    : null;
export const connectionPool =
  reusable ??
  new PaseoConnectionPool({
    vault: credentialVault,
    identity: clientIdentityStore,
    createClient: createMobileDaemonClient,
    appVersion: buildAppVersion(),
    clientInfo: buildHelloClientInfo(),
  });
root[GLOBAL_KEY] = connectionPool;
