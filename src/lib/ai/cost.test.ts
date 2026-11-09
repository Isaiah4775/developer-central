import { describe, expect, it } from "vitest";
import {
  addUsage,
  costOf,
  EMPTY_USAGE,
  estimateTokens,
  formatTokens,
  formatUsd,
} from "./cost";
import type { AiProviderConfig } from "@/types";

const provider = (patch: Partial<AiProviderConfig> = {}): AiProviderConfig => ({
  id: "test",
  kind: "openai",
  label: "Test",
  baseUrl: "https://example.test",
  model: "test-model",
  contextWindow: 8_000,
  inputPrice: 3,
  outputPrice: 15,
  enabled: true,
  temperature: 0.2,
  maxTokens: 2048,
  ...patch,
});

describe("costOf", () => {
  it("prices input and output per million tokens", () => {
    const cost = costOf({ inputTokens: 1000, outputTokens: 500, cachedTokens: 0 }, provider());
    expect(cost).toBeCloseTo(0.003 + 0.0075, 8);
  });

  it("returns zero without a provider or usage", () => {
    expect(costOf({ inputTokens: 10, outputTokens: 10, cachedTokens: 0 }, null)).toBe(0);
    expect(costOf(EMPTY_USAGE, provider())).toBe(0);
  });

  it("refuses to bill nonsense prices", () => {
    expect(
      costOf({ inputTokens: 100, outputTokens: 100, cachedTokens: 0 }, provider({ inputPrice: NaN })),
    ).toBe(0);
    expect(
      costOf({ inputTokens: 100, outputTokens: 100, cachedTokens: 0 }, provider({ outputPrice: -2 })),
    ).toBe(0);
  });

  it("does not bill cached tokens twice", () => {
    const plain = costOf({ inputTokens: 1_000_000, outputTokens: 0, cachedTokens: 0 }, provider());
    const cached = costOf(
      { inputTokens: 1_000_000, outputTokens: 0, cachedTokens: 900_000 },
      provider(),
    );
    expect(cached).toBe(plain);
  });
});

describe("usage and formatting", () => {
  it("adds each token field independently", () => {
    const sum = addUsage(
      { inputTokens: 1, outputTokens: 2, cachedTokens: 3 },
      { inputTokens: 4, outputTokens: 5, cachedTokens: 6 },
    );
    expect(sum).toEqual({ inputTokens: 5, outputTokens: 7, cachedTokens: 9 });
  });

  it("formats costs at a readable precision", () => {
    expect(formatUsd(0)).toBe("$0.00");
    expect(formatUsd(0.0012)).toBe("$0.0012");
    expect(formatUsd(1.239)).toBe("$1.24");
  });

  it("abbreviates token counts", () => {
    expect(formatTokens(999)).toBe("999");
    expect(formatTokens(1234)).toBe("1.2k");
    expect(formatTokens(2_400_000)).toBe("2.4M");
  });

  it("estimates tokens from character count", () => {
    expect(estimateTokens("")).toBe(0);
    expect(estimateTokens("12345678")).toBe(2);
  });
});
