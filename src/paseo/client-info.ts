import Constants from 'expo-constants';
import * as Device from 'expo-device';
import type { HelloClientInfo, HelloClientPlatform } from '@getpaseo/client';
import { Platform } from 'react-native';

/** Match HelloClientInfoSchema limits to avoid rejection of the entire hello. */
const LIMITS = {
  name: 128,
  appKind: 32,
  osName: 48,
  osVersion: 48,
  deviceModel: 96,
} as const;

const APP_KIND = 'mobile';

/**
 * Declare client identity only in hello for the host's device and session lists.
 * Omit missing optional fields instead of sending empty strings.
 */
export function buildAppVersion(): string {
  // Local builds lack a tag version. Use only the product name.
  const version = trimmed(Constants.expoConfig?.version);
  return version ? `Tether ${version}` : 'Tether';
}

export function buildHelloClientInfo(): HelloClientInfo {
  const android = Platform.OS === 'android';
  const ios = Platform.OS === 'ios';
  const deviceModel = deviceModelLabel();
  const osName = android ? 'Android' : (bounded(Device.osName, LIMITS.osName) ?? (ios ? 'iOS' : undefined));
  const name = bounded(Device.deviceName, LIMITS.name) ?? deviceModel;
  const osVersion = bounded(Device.osVersion, LIMITS.osVersion);
  return {
    appKind: APP_KIND,
    platform: platformName(Platform.OS),
    ...(name ? { name } : {}),
    ...(osName ? { osName } : {}),
    ...(osVersion ? { osVersion } : {}),
    ...(deviceModel ? { deviceModel } : {}),
    // Omit browserName for native clients.
  };
}

function platformName(os: string): HelloClientPlatform {
  switch (os) {
    case 'android':
    case 'ios':
    case 'web':
      return os;
    default:
      return 'unknown';
  }
}

/**
 * Match the official mobile manufacturer and model format, e.g. Xiaomi 25113PN0EC.
 * Skip the prefix for Pixel devices and models already containing the manufacturer.
 */
function deviceModelLabel(): string | undefined {
  const model = bounded(Device.modelName, LIMITS.deviceModel);
  if (!model) return undefined;
  const manufacturer = bounded(Device.manufacturer, LIMITS.deviceModel);
  if (!manufacturer) return model;
  const modelLower = model.toLowerCase();
  const manufacturerLower = manufacturer.toLowerCase();
  if (modelLower.startsWith(manufacturerLower) || modelLower.startsWith('pixel')) return model;
  const label = `${capitalize(manufacturer)} ${model}`;
  return label.slice(0, LIMITS.deviceModel);
}

function capitalize(value: string): string {
  return value === value.toLowerCase() ? value.charAt(0).toUpperCase() + value.slice(1) : value;
}

function bounded(value: string | null | undefined, max: number): string | undefined {
  const clean = trimmed(value);
  return clean ? clean.slice(0, max) : undefined;
}

function trimmed(value: string | null | undefined): string | undefined {
  const clean = value?.trim();
  return clean ? clean : undefined;
}
