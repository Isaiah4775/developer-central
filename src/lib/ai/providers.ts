import type { AiProviderConfig, AiSettings, ProviderKind } from "@/types";

/**
 * Provider catalogue. Every entry is editable after it is added, so a new
 * OpenAI-compatible service only needs a row here — the request pipeline is
 * shared, which is what keeps "add a provider" cheap.
 */
export interface ProviderPreset {
  id: string;
  kind: ProviderKind;
  label: string;
  baseUrl: string;
  model: string;
  contextWindow: number;
  inputPrice: number;
  outputPrice: number;
  temperature: number;
  maxTokens: number;
}

export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: "openai",
    kind: "openai",
    label: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    model: "gpt-4o-mini",
    contextWindow: 128_000,
    inputPrice: 0.15,
    outputPrice: 0.6,
    temperature: 0.2,
    maxTokens: 2048,
  },
  {
    id: "anthropic",
    kind: "anthropic",
    label: "Anthropic",
    baseUrl: "https://api.anthropic.com",
    model: "claude-sonnet-4-5",
    contextWindow: 200_000,
    inputPrice: 3,
    outputPrice: 15,
    temperature: 0.2,
    maxTokens: 4096,
  },
  {
    id: "google",
    kind: "google",
    label: "Google",
    baseUrl: "https://generativelanguage.googleapis.com",
    model: "gemini-2.0-flash",
    contextWindow: 1_000_000,
    inputPrice: 0.1,
    outputPrice: 0.4,
    temperature: 0.2,
    maxTokens: 2048,
  },
  {
    id: "deepseek",
    kind: "openai",
    label: "DeepSeek",
    baseUrl: "https://api.deepseek.com/v1",
    model: "deepseek-chat",
    contextWindow: 64_000,
    inputPrice: 0.27,
    outputPrice: 1.1,
    temperature: 0.2,
    maxTokens: 2048,
  },
  {
    id: "openrouter",
    kind: "openai",
    label: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    model: "openai/gpt-4o-mini",
    contextWindow: 128_000,
    inputPrice: 0.15,
    outputPrice: 0.6,
    temperature: 0.2,
    maxTokens: 2048,
  },
  {
    id: "custom",
    kind: "openai",
    label: "Custom (OpenAI-compatible)",
    baseUrl: "http://localhost:11434/v1",
    model: "llama3.1",
    contextWindow: 32_000,
    inputPrice: 0,
    outputPrice: 0,
    temperature: 0.2,
    maxTokens: 1024,
  },
];

export const KIND_LABELS: Record<ProviderKind, string> = {
  openai: "OpenAI-compatible",
  anthropic: "Anthropic Messages",
  google: "Google Gemini",
};

/** A workspace rarely needs more endpoints than this; the list stays scannable. */
export const MAX_PROVIDERS = 12;

export function clampNumber(value: number, min: number, max: number, fallback: number): number {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  return Math.min(max, Math.max(min, numeric));
}

/**
 * Fill in anything an older settings file (or a hand edit) left out, so the rest
 * of the app can treat every numeric field as real.
 */
export function normalizeProvider(provider: AiProviderConfig): AiProviderConfig {
  const preset = PROVIDER_PRESETS.find((entry) => entry.id === provider.id);
  return {
    ...provider,
    label: provider.label?.trim() || preset?.label || provider.id,
    baseUrl: provider.baseUrl?.trim() || preset?.baseUrl || "",
    model: provider.model?.trim() || preset?.model || "",
    contextWindow: Math.round(
      clampNumber(provider.contextWindow, 1_000, 2_000_000, preset?.contextWindow ?? 32_000),
    ),
    inputPrice: clampNumber(provider.inputPrice, 0, 1_000, preset?.inputPrice ?? 0),
    outputPrice: clampNumber(provider.outputPrice, 0, 1_000, preset?.outputPrice ?? 0),
    temperature: clampNumber(provider.temperature, 0, 2, preset?.temperature ?? 0.2),
    maxTokens: Math.round(clampNumber(provider.maxTokens, 64, 32_000, preset?.maxTokens ?? 2048)),
    enabled: Boolean(provider.enabled),
  };
}

export function normalizeAiSettings(ai: AiSettings): AiSettings {
  const source = Array.isArray(ai.providers) && ai.providers.length > 0
    ? ai.providers
    : defaultProviders();
  const providers = source.map(normalizeProvider);
  const activeProvider = providers.some((provider) => provider.id === ai.activeProvider)
    ? ai.activeProvider
    : (firstEnabled(providers)?.id ?? providers[0]?.id ?? "");
  return {
    ...ai,
    providers,
    activeProvider,
    allowEdits: ai.allowEdits !== false,
    enabled: Boolean(ai.enabled),
  };
}

/** The starting configuration a brand-new install ships with. */
export function defaultProviders(): AiProviderConfig[] {
  return PROVIDER_PRESETS.map((preset, index) => ({
    id: preset.id,
    kind: preset.kind,
    label: preset.label,
    baseUrl: preset.baseUrl,
    model: preset.model,
    contextWindow: preset.contextWindow,
    inputPrice: preset.inputPrice,
    outputPrice: preset.outputPrice,
    temperature: preset.temperature,
    maxTokens: preset.maxTokens,
    enabled: index === 0,
  }));
}

export function providerById(
  providers: AiProviderConfig[],
  id: string,
): AiProviderConfig | null {
  return providers.find((provider) => provider.id === id) ?? null;
}

/** First enabled provider, used when the active one is disabled or missing. */
export function firstEnabled(providers: AiProviderConfig[]): AiProviderConfig | null {
  return providers.find((provider) => provider.enabled) ?? providers[0] ?? null;
}

/**
 * The provider a request actually goes to: the chosen one when it is enabled,
 * otherwise the first enabled record. Never a disabled endpoint.
 */
export function resolveProvider(
  providers: AiProviderConfig[],
  activeId: string,
): AiProviderConfig | null {
  const active = providerById(providers, activeId);
  if (active?.enabled) return active;
  return firstEnabled(providers);
}

/** Unique id for a newly added provider, derived from its label. */
export function uniqueProviderId(providers: AiProviderConfig[], label: string): string {
  const slug =
    label
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "provider";
  let id = slug;
  let suffix = 2;
  while (providers.some((provider) => provider.id === id)) {
    id = `${slug}-${suffix}`;
    suffix += 1;
  }
  return id;
}

/** Build a provider record from a catalogue entry, ready to be edited. */
export function providerFromPreset(preset: ProviderPreset, id: string): AiProviderConfig {
  return {
    id,
    kind: preset.kind,
    label: preset.label,
    baseUrl: preset.baseUrl,
    model: preset.model,
    contextWindow: preset.contextWindow,
    inputPrice: preset.inputPrice,
    outputPrice: preset.outputPrice,
    temperature: preset.temperature,
    maxTokens: preset.maxTokens,
    enabled: true,
  };
}

/** Reorder the catalogue; `delta` of -1 moves one step towards the top. */
export function moveProvider(
  providers: AiProviderConfig[],
  id: string,
  delta: number,
): AiProviderConfig[] {
  const index = providers.findIndex((provider) => provider.id === id);
  const target = index + delta;
  if (index < 0 || target < 0 || target >= providers.length) return providers;
  const next = [...providers];
  const [moved] = next.splice(index, 1);
  next.splice(target, 0, moved);
  return next;
}
