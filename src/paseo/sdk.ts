import {
  createPaseoApi,
  type HelloClientInfo,
  type PaseoApi,
} from '@getpaseo/client';

import {
  DaemonClientCore,
  type DaemonClientConfig,
} from '@getpaseo/client/internal/daemon-client-core';

import { nativeWebSocketFactory } from '@getpaseo/client/internal/daemon-client-websocket-transport';
import { CLIENT_CAPS } from '@getpaseo/protocol/client-capabilities';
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
  /** Device identity sent in `hello` so the daemon can label this client. */
  clientInfo?: HelloClientInfo;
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
  clientInfo,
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
    ...(clientInfo ? { clientInfo } : {}),
    ...(runtimeGeneration !== undefined ? { runtimeGeneration } : {}),
    ...(connectTimeoutMs !== undefined ? { connectTimeoutMs } : {}),
    ...(reconnect ? { reconnect } : {}),
    ...(credential.password ? { password: credential.password } : {}),
    suppressSendErrors: true,
    logger: quietLogger,
    capabilities: { [CLIENT_CAPS.pluginTimelineItems]: false },
    webSocketFactory: nativeWebSocketFactory,
    // 不用 `providerSnapshots: 'wire'`：那会只把 compactSnapshot / 哈希推给调用方自己的快照缓存，
    // 让 providers.snapshot().entries 为空（daemon 0.20.2 就是这么回的）。SDK 默认会把 compact 展开成 entries，
    // providers.subscribe 的推送也走同一个开关。
    e2ee: {
      enabled: true,
      daemonPublicKeyB64: credential.daemonPublicKeyB64,
      minimumMode: 'protected',
    },
  };
}

export function createMobileDaemonClient(options: MobileClientOptions): DaemonClientCore {
  return new DaemonClientCore(buildMobileClientConfig(options));
}

/** Public SDK facade for directory, provider, agent, and timeline work. */
export function createMobileApi(client: DaemonClientCore): PaseoApi {
  return createPaseoApi(client);
}

/** Small public-facing commands that are not part of the high-level facade yet. */
export function updateAgentName(client: DaemonClientCore, agentId: string, name: string): Promise<void> {
  return client.updateAgent(agentId, { name });
}

export async function uploadFile(client: DaemonClientCore, input: Parameters<DaemonClientCore['uploadFile']>[0]) {
  const result = await client.uploadFile(input);
  if (result.error || !result.file) throw new Error(result.error ?? 'file_upload_failed');
  return result.file;
}

export function cancelAgent(client: DaemonClientCore, agentId: string): Promise<void> {
  return client.cancelAgent(agentId);
}

export function readFile(
  client: DaemonClientCore,
  cwd: string,
  path: string,
  maxBytes = 16 * 1024 * 1024,
  timeoutMs = 15_000,
) {
  return client.readFile(cwd, path, undefined, maxBytes, timeoutMs);
}

export async function updateAgentConfiguration(
  client: DaemonClientCore,
  agentId: string,
  patch: { modelId?: string; thinkingId?: string; modeId?: string },
): Promise<void> {
  if (patch.modelId !== undefined) await client.setAgentModel(agentId, patch.modelId);
  if (patch.thinkingId !== undefined) await client.setAgentThinkingOption(agentId, patch.thinkingId || null);
  if (patch.modeId !== undefined) await client.setAgentMode(agentId, patch.modeId);
}

export async function updateAgentProviderOptions(
  client: DaemonClientCore,
  agentId: string,
  options: Record<string, unknown>,
): Promise<void> {
  await client.setAgentOptions(agentId, options);
}

export type MobileDaemonClient = DaemonClientCore;
