import * as Network from 'expo-network';
import { AppState } from 'react-native';

import type { PaseoConnectionPool } from './connection-pool';
import { bindConnectionPoolLifecycle } from './lifecycle';

export function bindExpoConnectionPoolLifecycle(pool: PaseoConnectionPool): () => void {
  const normalizeAppState = (state: string) =>
    state === 'active' || state === 'background' || state === 'inactive' ? state : 'unknown';
  const appSource = {
    currentState: normalizeAppState(AppState.currentState ?? 'unknown'),
    addEventListener(_type: 'change', listener: (state: 'active' | 'background' | 'inactive' | 'unknown') => void) {
      return AppState.addEventListener('change', (state) => listener(normalizeAppState(state)));
    },
  } as const;
  const networkSource = {
    addEventListener: Network.addNetworkStateListener,
  };
  const removeLifecycle = bindConnectionPoolLifecycle(pool, appSource, networkSource);
  let disposed = false;
  void Network.getNetworkStateAsync().then((state) => {
    if (!disposed && typeof state.isConnected === 'boolean') {
      pool.setNetworkAvailable(state.isConnected);
    }
  }).catch(() => {
    // If the native capability is temporarily unavailable, the SDK socket remains authoritative.
  });
  return () => {
    disposed = true;
    removeLifecycle();
  };
}
