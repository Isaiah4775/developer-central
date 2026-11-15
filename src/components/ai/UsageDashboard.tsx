import { useMemo } from "react";
import { summarizeUsage } from "@/lib/ai/analytics";
import { formatTokens, formatUsd } from "@/lib/ai/cost";
import { useAiStore } from "@/state/aiStore";

/** Read-only breakdown of recorded AI usage across every saved conversation. */
export function UsageDashboard({ onClose }: { onClose: () => void }) {
  const conversations = useAiStore((state) => state.conversations);
  const summary = useMemo(() => summarizeUsage(conversations), [conversations]);

  return (
    <section className="usage-dashboard" aria-labelledby="usage-dashboard-title">
      <header className="usage-dashboard__header">
        <h3 id="usage-dashboard-title">AI usage</h3>
        <button className="btn btn--sm" onClick={onClose}>
          Close
        </button>
      </header>
      <dl className="usage-dashboard__totals">
        <div>
          <dt>Conversations</dt>
          <dd>{summary.conversations}</dd>
        </div>
        <div>
          <dt>Replies</dt>
          <dd>{summary.replies}</dd>
        </div>
        <div>
          <dt>Tokens in / out</dt>
          <dd>
            {formatTokens(summary.usage.inputTokens)} / {formatTokens(summary.usage.outputTokens)}
          </dd>
        </div>
        <div>
          <dt>Recorded cost</dt>
          <dd>{formatUsd(summary.cost)}</dd>
        </div>
      </dl>
      {summary.rows.length === 0 ? (
        <p className="usage-dashboard__empty">No replies with recorded usage yet.</p>
      ) : (
        <table className="usage-dashboard__table">
          <caption className="sr-only">Usage by provider and model</caption>
          <thead>
            <tr>
              <th scope="col">Model</th>
              <th scope="col">Replies</th>
              <th scope="col">Tokens in / out</th>
              <th scope="col">Cost</th>
            </tr>
          </thead>
          <tbody>
            {summary.rows.map((row) => (
              <tr key={row.key}>
                <td className="mono">{row.model}</td>
                <td>{row.replies}</td>
                <td>
                  {formatTokens(row.usage.inputTokens)} / {formatTokens(row.usage.outputTokens)}
                </td>
                <td>{formatUsd(row.cost)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
