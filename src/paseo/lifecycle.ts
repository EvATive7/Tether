import type { PaseoConnectionPool } from './connection-pool';

export type AppLifecycleState = 'active' | 'background' | 'inactive' | 'unknown';

export interface AppLifecycleSource {
  currentState: AppLifecycleState;
  addEventListener(
    type: 'change',
    listener: (state: AppLifecycleState) => void,
  ): { remove(): void };
}

export interface NetworkStateSource {
  isConnected?: boolean;
  addEventListener(listener: (state: { isConnected?: boolean }) => void): { remove(): void };
}

/** Bind native lifecycle sources once; network notifications accelerate retries but never imply a healthy socket. */
export function bindConnectionPoolLifecycle(
  pool: Pick<PaseoConnectionPool, 'setAppVisible' | 'setNetworkAvailable'>,
  appState: AppLifecycleSource,
  network: NetworkStateSource,
): () => void {
  const appSubscription = appState.addEventListener('change', (state) => {
    pool.setAppVisible(state === 'active');
  });
  const networkSubscription = network.addEventListener((state) => {
    if (typeof state.isConnected === 'boolean') pool.setNetworkAvailable(state.isConnected);
  });
  pool.setAppVisible(appState.currentState === 'active');
  if (typeof network.isConnected === 'boolean') pool.setNetworkAvailable(network.isConnected);

  return () => {
    appSubscription.remove();
    networkSubscription.remove();
  };
}
