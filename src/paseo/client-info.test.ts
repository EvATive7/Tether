import { beforeEach, describe, expect, it, vi } from 'vitest';

import { buildAppVersion, buildHelloClientInfo } from './client-info';

const state = vi.hoisted(() => ({
  device: {
    manufacturer: 'xiaomi' as string | null,
    modelName: '25113PN0EC' as string | null,
    osName: 'POCO/vayu_eea/vayu:11/RKQ1.200826.002' as string | null,
    osVersion: '13' as string | null,
    deviceName: "Vivian's phone" as string | null,
  },
  config: { version: '0.3.0' } as { version?: string },
  platform: { OS: 'android' as string },
}));

vi.mock('expo-device', () => state.device);
vi.mock('expo-constants', () => ({ default: { expoConfig: state.config } }));
vi.mock('react-native', () => ({ Platform: state.platform }));

describe('buildAppVersion', () => {
  beforeEach(() => {
    state.config.version = '0.3.0';
  });

  it('prefixes the Expo version with the product name', () => {
    expect(buildAppVersion()).toBe('Tether 0.3.0');
  });

  it('still sends the product name without a version', () => {
    state.config.version = undefined;
    expect(buildAppVersion()).toBe('Tether');
  });
});

describe('buildHelloClientInfo', () => {
  beforeEach(() => {
    Object.assign(state.device, {
      manufacturer: 'xiaomi',
      modelName: '25113PN0EC',
      osName: 'POCO/vayu_eea/vayu:11/RKQ1.200826.002',
      osVersion: '13',
      deviceName: "Vivian's phone",
    });
    state.platform.OS = 'android';
  });

  it('declares a mobile client with the Android device identity', () => {
    expect(buildHelloClientInfo()).toEqual({
      appKind: 'mobile',
      platform: 'android',
      name: "Vivian's phone",
      osName: 'Android',
      osVersion: '13',
      deviceModel: 'Xiaomi 25113PN0EC',
    });
  });

  it('maps ios, web and unknown platforms and falls back to iOS as the OS name', () => {
    state.platform.OS = 'ios';
    state.device.manufacturer = 'Apple';
    state.device.modelName = 'iPhone 15';
    state.device.osName = 'iPadOS';
    expect(buildHelloClientInfo()).toMatchObject({ platform: 'ios', osName: 'iPadOS', deviceModel: 'Apple iPhone 15' });

    state.device.osName = null;
    expect(buildHelloClientInfo().osName).toBe('iOS');

    state.platform.OS = 'web';
    state.device.osName = 'Windows';
    expect(buildHelloClientInfo()).toMatchObject({ platform: 'web', osName: 'Windows' });

    state.platform.OS = 'macos';
    expect(buildHelloClientInfo().platform).toBe('unknown');
  });

  it('does not repeat a manufacturer the model already carries', () => {
    Object.assign(state.device, { manufacturer: 'Google', modelName: 'Google Pixel 8' });
    expect(buildHelloClientInfo().deviceModel).toBe('Google Pixel 8');

    state.device.modelName = 'Pixel 8';
    expect(buildHelloClientInfo().deviceModel).toBe('Pixel 8');

    state.device.modelName = 'google pixel 8';
    expect(buildHelloClientInfo().deviceModel).toBe('google pixel 8');
  });

  it('capitalizes an all-lowercase manufacturer and omits an unknown model', () => {
    Object.assign(state.device, { manufacturer: 'xiaomi', modelName: '25113PN0EC' });
    expect(buildHelloClientInfo().deviceModel).toBe('Xiaomi 25113PN0EC');

    state.device.modelName = null;
    expect(buildHelloClientInfo().deviceModel).toBeUndefined();

    state.device.manufacturer = null;
    expect(buildHelloClientInfo().deviceModel).toBeUndefined();
  });

  it('falls back to the device model when the device name is unavailable', () => {
    state.device.deviceName = '   ';
    expect(buildHelloClientInfo().name).toBe('Xiaomi 25113PN0EC');

    state.device.deviceName = null;
    state.device.manufacturer = null;
    state.device.modelName = null;
    expect(buildHelloClientInfo().name).toBeUndefined();
  });

  it('omits every empty field instead of sending empty strings', () => {
    Object.assign(state.device, {
      manufacturer: null,
      modelName: '',
      osName: '  ',
      osVersion: null,
      deviceName: null,
    });
    state.platform.OS = 'web';
    expect(buildHelloClientInfo()).toEqual({ appKind: 'mobile', platform: 'web' });
  });

  it('truncates every field to the protocol schema limits', () => {
    Object.assign(state.device, {
      manufacturer: '',
      modelName: 'M'.repeat(200),
      osVersion: 'V'.repeat(200),
      deviceName: 'N'.repeat(200),
    });
    state.platform.OS = 'ios';
    state.device.osName = 'O'.repeat(200);

    const info = buildHelloClientInfo();
    expect(info.name).toHaveLength(128);
    expect(info.osName).toHaveLength(48);
    expect(info.osVersion).toHaveLength(48);
    expect(info.deviceModel).toHaveLength(96);
    expect(info.appKind).toBe('mobile');
  });
});
