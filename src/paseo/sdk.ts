import {
  DaemonClient,
  type DaemonClientConfig,
} from '@getpaseo/client/internal/daemon-client';
import { nativeWebSocketFactory } from '@getpaseo/client/internal/daemon-client-websocket-transport';
import { buildRelayWebSocketUrl } from '@getpaseo/protocol/daemon-endpoints';

import type { StoredHostCredential } from './credentials';

export type PaseoConnectionCredential = Pick<
  StoredHostCredential,
  'serverId' | 'daemonPublicKeyB64' | 'relay' | 'password'
>;

const quietLogger = {
  debug: (_value: object, _message?: string) => undefined,
  info: (_value: object, _message?: string) => undefined,
  warn: (_value: object, _message?: string) => undefined,
  error: (_value: object, _message?: string) => undefined,
};

export type MobileClientOptions = {
  credential: PaseoConnectionCredential;
  clientId: string;
  appVersion?: string;
  runtimeGeneration?: number;
  connectTimeoutMs?: number;
  reconnect?: DaemonClientConfig['reconnect'];
};

/**
 * `@getpaseo/client` 的公共 facade 缺少 mobile hello、心跳、中断、上传和运行中配置 API。
 * 所有 internal export 只能在本文件出现，升级 SDK 时只需审查这一处和对应契约测试。
 */
export function buildMobileClientConfig({
  credential,
  clientId,
  appVersion,
  runtimeGeneration,
  connectTimeoutMs,
  reconnect,
}: MobileClientOptions): DaemonClientConfig {
  return {
    url: buildRelayWebSocketUrl({
      endpoint: credential.relay.endpoint,
      useTls: credential.relay.useTls,
      serverId: credential.serverId,
      role: 'client',
    }),
    clientId,
    clientType: 'mobile',
    ...(appVersion ? { appVersion } : {}),
    ...(runtimeGeneration !== undefined ? { runtimeGeneration } : {}),
    ...(connectTimeoutMs !== undefined ? { connectTimeoutMs } : {}),
    ...(reconnect ? { reconnect } : {}),
    ...(credential.password ? { password: credential.password } : {}),
    suppressSendErrors: true,
    logger: quietLogger,
    webSocketFactory: nativeWebSocketFactory,
    providerSnapshots: 'wire',
    e2ee: {
      enabled: true,
      daemonPublicKeyB64: credential.daemonPublicKeyB64,
      minimumMode: 'protected',
    },
  };
}

export function createMobileDaemonClient(options: MobileClientOptions): DaemonClient {
  return new DaemonClient(buildMobileClientConfig(options));
}

export type MobileDaemonClient = DaemonClient;
