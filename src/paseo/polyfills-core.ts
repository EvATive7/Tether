import { Buffer } from 'buffer';

export type FillRandomValues = <T extends ArrayBufferView | null>(array: T) => T;

type CryptoTarget = {
  getRandomValues?: FillRandomValues;
  randomUUID?: () => string;
};

export type RuntimePolyfillTarget = {
  TextEncoder?: typeof TextEncoder;
  TextDecoder?: typeof TextDecoder;
  crypto?: CryptoTarget;
};

function uuidV4(fill: FillRandomValues): `${string}-${string}-${string}-${string}-${string}` {
  const bytes = fill(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0'));
  return `${hex.slice(0, 4).join('')}-${hex.slice(4, 6).join('')}-${hex.slice(6, 8).join('')}-${hex
    .slice(8, 10)
    .join('')}-${hex.slice(10).join('')}`;
}

/** Install Web APIs required by Paseo E2EE on Hermes when missing from React Native. */
export function installRuntimePolyfills(target: RuntimePolyfillTarget, fallbackRandom: FillRandomValues): void {
  const nativeRandom =
    typeof target.crypto?.getRandomValues === 'function'
      ? target.crypto.getRandomValues.bind(target.crypto)
      : undefined;
  const fill: FillRandomValues = (array) => (nativeRandom ?? fallbackRandom)(array);

  if (typeof target.TextEncoder !== 'function') {
    class BufferTextEncoder {
      encode(input = ''): Uint8Array {
        return Uint8Array.from(Buffer.from(input, 'utf8'));
      }
    }
    target.TextEncoder = BufferTextEncoder as unknown as typeof TextEncoder;
  }

  if (typeof target.TextDecoder !== 'function') {
    class BufferTextDecoder {
      decode(input?: ArrayBuffer | ArrayBufferView): string {
        if (input === undefined) return '';
        if (input instanceof ArrayBuffer) return Buffer.from(input).toString('utf8');
        return Buffer.from(
          input.buffer as ArrayBuffer,
          input.byteOffset,
          input.byteLength,
        ).toString('utf8');
      }
    }
    target.TextDecoder = BufferTextDecoder as unknown as typeof TextDecoder;
  }

  target.crypto ??= {};
  target.crypto.getRandomValues ??= fill;
  target.crypto.randomUUID ??= () => uuidV4(fill);
}
