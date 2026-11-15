import type { AiUsage, Conversation } from "@/types";
import { addUsage, EMPTY_USAGE } from "@/lib/ai/cost";

export interface ModelUsageRow {
  key: string;
  providerId: string;
  model: string;
  replies: number;
  usage: AiUsage;
  /** Sum of the per-reply cost recorded when each reply was made. */
  cost: number;
}

export interface UsageSummary {
  conversations: number;
  replies: number;
  usage: AiUsage;
  cost: number;
  rows: ModelUsageRow[];
}

/**
 * Totals for every assistant reply that has recorded usage, grouped by
 * provider and model. Costs use the price recorded with each reply, so a later
 * price change does not rewrite history. Pure: no storage or network access.
 */
export function summarizeUsage(conversations: Conversation[]): UsageSummary {
  const byKey = new Map<string, ModelUsageRow>();
  let replies = 0;
  let usage = EMPTY_USAGE;
  let cost = 0;

  for (const conversation of conversations) {
    for (const message of conversation.messages) {
      if (message.role !== "assistant" || !message.usage) continue;
      const key = `${conversation.providerId}\u0000${conversation.model}`;
      let row = byKey.get(key);
      if (!row) {
        row = {
          key,
          providerId: conversation.providerId,
          model: conversation.model,
          replies: 0,
          usage: EMPTY_USAGE,
          cost: 0,
        };
        byKey.set(key, row);
      }
      const replyCost = Number.isFinite(message.cost) && (message.cost ?? 0) > 0 ? (message.cost as number) : 0;
      row.replies += 1;
      row.usage = addUsage(row.usage, message.usage);
      row.cost += replyCost;
      replies += 1;
      usage = addUsage(usage, message.usage);
      cost += replyCost;
    }
  }

  const rows = [...byKey.values()].sort((a, b) => b.cost - a.cost || b.replies - a.replies);
  return { conversations: conversations.length, replies, usage, cost, rows };
}
