import { describe, expect, it } from 'vitest';

import { isDeviceLocalUri } from './local-image-uri';

describe('isDeviceLocalUri', () => {
  it('accepts device file and Android content URIs', () => {
    expect(isDeviceLocalUri('file:///data/user/0/app/cache/image.jpg')).toBe(true);
    expect(isDeviceLocalUri('content://media/external/images/1')).toBe(true);
  });

  it('rejects remote URLs, daemon paths, malformed file URLs, and missing values', () => {
    expect(isDeviceLocalUri('https://daemon.example/image.jpg')).toBe(false);
    expect(isDeviceLocalUri('/remote/path/image.jpg')).toBe(false);
    expect(isDeviceLocalUri('file://daemon/path/image.jpg')).toBe(false);
    expect(isDeviceLocalUri(undefined)).toBe(false);
    expect(isDeviceLocalUri(null)).toBe(false);
  });
});
