import type { AgentConfig, AgentProfile, Provider } from '@/types';

export function availableProfiles(providers: Provider[], profiles: AgentProfile[] = []) {
  return profiles.flatMap((profile) => {
    const provider = providers.find((p) => p.id === profile.provider && p.models.length > 0);
    if (!provider) return [];
    const model = profile.modelId
      ? provider.models.find((m) => m.id === profile.modelId)?.name ?? profile.modelId
      : provider.models[0].name;
    return [{ profile, provider, model }];
  });
}

/** The same model-specific defaults apply to profiles and new chat settings. */
export function resolveProviderConfig(provider: Provider, selection: Partial<AgentConfig> = {}): AgentConfig {
  const modelId = provider.models.find((m) => m.id === selection.modelId)?.id ?? provider.models[0]?.id ?? '';
  const thinking = provider.thinkingByModel?.[modelId] ?? provider.thinking;
  return {
    provider: provider.id,
    modelId,
    modeId: provider.modes.find((m) => m.id === selection.modeId)?.id
      ?? provider.modes.find((m) => m.id === provider.defaultModeId)?.id ?? provider.modes[0]?.id ?? '',
    thinkingId: thinking.find((t) => t.id === selection.thinkingId)?.id
      ?? thinking.find((t) => t.id === provider.defaultThinkingByModel?.[modelId])?.id ?? thinking[0]?.id ?? '',
  };
}

export function applyProfile(provider: Provider, profile: AgentProfile) {
  const config = resolveProviderConfig(provider, profile);
  const fallback = (['modelId', 'modeId', 'thinkingId'] as const).some((key) =>
    profile[key] !== undefined && profile[key] !== config[key]);
  return { config, launch: profile.launch, fallback };
}
