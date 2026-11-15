import { describe, expect, it } from "vitest";
import type { ChatMessage, Conversation } from "@/types";
import { summarizeUsage } from "./analytics";

function reply(id: string, input: number, output: number, cost?: number): ChatMessage {
  return {
    id,
    role: "assistant",
    content: "ok",
    createdAt: 1,
    usage: { inputTokens: input, outputTokens: output, cachedTokens: 0 },
    cost,
  };
}

function conversation(id: string, providerId: string, model: string, messages: ChatMessage[]): Conversation {
  return { id, title: id, createdAt: 1, updatedAt: 1, providerId, model, messages };
}

describe("summarizeUsage", () => {
  it("returns zeroed totals when there is no recorded usage", () => {
    const summary = summarizeUsage([]);
    expect(summary).toMatchObject({ conversations: 0, replies: 0, cost: 0, rows: [] });
  });

  it("groups replies by provider and model and sums tokens and recorded cost", () => {
    const summary = summarizeUsage([
      conversation("a", "p1", "m1", [
        { id: "u", role: "user", content: "hi", createdAt: 1 },
        reply("r1", 100, 50, 0.25),
        reply("r2", 10, 5, 0.05),
      ]),
      conversation("b", "p2", "m2", [reply("r3", 1, 1, 1)]),
    ]);

    expect(summary.conversations).toBe(2);
    expect(summary.replies).toBe(3);
    expect(summary.usage).toEqual({ inputTokens: 111, outputTokens: 56, cachedTokens: 0 });
    expect(summary.cost).toBeCloseTo(1.3);
    expect(summary.rows.map((row) => row.key)).toEqual(["p2\u0000m2", "p1\u0000m1"]);
    expect(summary.rows[1]).toMatchObject({ replies: 2, cost: expect.any(Number) });
  });

  it("ignores non-finite or negative recorded costs instead of summing them", () => {
    const summary = summarizeUsage([
      conversation("a", "p1", "m1", [reply("r1", 1, 1, Number.NaN), reply("r2", 1, 1, -5)]),
    ]);
    expect(summary.cost).toBe(0);
    expect(summary.replies).toBe(2);
  });
});
