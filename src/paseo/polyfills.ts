import * as ExpoCrypto from 'expo-crypto';

import { installRuntimePolyfills, type FillRandomValues, type RuntimePolyfillTarget } from './polyfills-core';

const expoRandom: FillRandomValues = <T extends ArrayBufferView | null>(array: T): T => {
  if (array === null) return array;
  return ExpoCrypto.getRandomValues(
    array as unknown as Parameters<typeof ExpoCrypto.getRandomValues>[0],
  ) as unknown as T;
};

installRuntimePolyfills(globalThis as unknown as RuntimePolyfillTarget, expoRandom);
