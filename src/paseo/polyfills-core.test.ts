import { describe, expect, it, vi } from 'vitest';

import {
  installRuntimePolyfills,
  type FillRandomValues,
  type RuntimePolyfillTarget,
} from './polyfills-core';

const BYTES = Uint8Array.from([
  0x00, 0x11, 0x22, 0x33, 0x44, 0x55, 0x66, 0x77, 0x88, 0x99, 0xaa, 0xbb, 0xcc, 0xdd, 0xee,
  0xff,
]);

function filler(spy = vi.fn()): FillRandomValues {
  return <T extends ArrayBufferView | null>(array: T): T => {
    spy();
    if (array) new Uint8Array(array.buffer as ArrayBuffer, array.byteOffset, array.byteLength).set(BYTES);
    return array;
  };
}

describe('installRuntimePolyfills', () => {
  it('uses the injected CSPRNG and creates a standards-compliant UUID v4', () => {
    const target: RuntimePolyfillTarget = {};
    installRuntimePolyfills(target, filler());

    expect(target.crypto?.randomUUID?.()).toBe('00112233-4455-4677-8899-aabbccddeeff');
  });

  it('prefers a native getRandomValues implementation', () => {
    const native = vi.fn();
    const fallback = vi.fn();
    const target: RuntimePolyfillTarget = { crypto: { getRandomValues: filler(native) } };
    installRuntimePolyfills(target, filler(fallback));

    target.crypto?.randomUUID?.();
    expect(native).toHaveBeenCalledOnce();
    expect(fallback).not.toHaveBeenCalled();
  });

  it('installs UTF-8 TextEncoder/TextDecoder fallbacks without replacing native ones', () => {
    const target: RuntimePolyfillTarget = {};
    installRuntimePolyfills(target, filler());
    const encoded = new target.TextEncoder!().encode('你好, Paseo');
    expect(new target.TextDecoder!().decode(encoded)).toBe('你好, Paseo');

    const encoder = TextEncoder;
    const decoder = TextDecoder;
    const native: RuntimePolyfillTarget = { TextEncoder: encoder, TextDecoder: decoder };
    installRuntimePolyfills(native, filler());
    expect(native.TextEncoder).toBe(encoder);
    expect(native.TextDecoder).toBe(decoder);
  });
});
