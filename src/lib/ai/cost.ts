import type { AiProviderConfig, AiUsage } from "@/types";

export const EMPTY_USAGE: AiUsage = {
  inputTokens: 0,
  outputTokens: 0,
  cachedTokens: 0,
};

export function addUsage(a: AiUsage, b: AiUsage): AiUsage {
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    cachedTokens: a.cachedTokens + b.cachedTokens,
  };
}

/**
 * Prices are stored as USD per million tokens, the unit every provider publishes.
 * Cached tokens are surfaced for transparency but not billed separately: providers
 * already report the discounted figure inside `inputTokens`.
 */
export function costOf(usage: AiUsage, provider: AiProviderConfig | null): number {
  if (!provider) return 0;
  const { inputPrice, outputPrice } = provider;
  // A malformed catalogue entry must never produce a bill: negative or non-finite
  // prices are refused outright rather than summed with the valid side.
  if (
    !Number.isFinite(inputPrice) ||
    !Number.isFinite(outputPrice) ||
    inputPrice < 0 ||
    outputPrice < 0
  ) {
    return 0;
  }
  const input = (usage.inputTokens / 1_000_000) * inputPrice;
  const output = (usage.outputTokens / 1_000_000) * outputPrice;
  const total = input + output;
  return Number.isFinite(total) && total > 0 ? total : 0;
}

export function formatUsd(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "$0.00";
  if (value < 0.01) return `$${value.toFixed(4)}`;
  if (value < 1) return `$${value.toFixed(3)}`;
  return `$${value.toFixed(2)}`;
}

export function formatTokens(count: number): string {
  if (!Number.isFinite(count) || count <= 0) return "0";
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1)}M`;
  if (count >= 1_000) return `${(count / 1_000).toFixed(1)}k`;
  return String(Math.round(count));
}

/** Rough, provider-independent token estimate for context previews. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}
