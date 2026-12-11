import Constants from 'expo-constants';
import * as Device from 'expo-device';
import type { HelloClientInfo, HelloClientPlatform } from '@getpaseo/client';
import { Platform } from 'react-native';

/** 与 `HelloClientInfoSchema` 的长度上限一致；超长会让电脑端拒绝整个 hello。 */
const LIMITS = {
  name: 128,
  appKind: 32,
  osName: 48,
  osVersion: 48,
  deviceModel: 96,
} as const;

const APP_KIND = 'mobile';

/**
 * 客户端身份只在 `hello` 里声明，供电脑端在“设备/会话”列表里显示型号与版本。
 * 字段全部可选：拿不到的值一律省略，不要发空字符串。
 */
export function buildAppVersion(): string {
  // 本地构建没有注入 tag 派生的版本，此时只有产品名。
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
    // 不发送 `browserName`：只对浏览器/Web 客户端有意义。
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
 * 官方移动端把厂商与型号拼在一起（例如 "Xiaomi 25113PN0EC"），但型号已经带厂商名或
 * Pixel 的机型不重复拼接。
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
