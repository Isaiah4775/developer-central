import { useCallback, useEffect, useState } from "react";
import * as backend from "@/services/backend";
import { useAppStore } from "@/state/store";
import { confirmDialog } from "@/state/dialogs";
import { isDesktop } from "@/services/backend";
import type { IntegrationItem, IntegrationKind, IntegrationStatus } from "@/types";

const SERVICES: { kind: IntegrationKind; label: string }[] = [
  { kind: "figma", label: "Figma" },
  { kind: "linear", label: "Linear" },
  { kind: "jira", label: "Jira" },
  { kind: "notion", label: "Notion" },
  { kind: "slack", label: "Slack" },
];

/**
 * Connected-service view: one tab per service with a saved token. Status and
 * items are fetched by Rust with the keychain token; the token itself never
 * reaches this component. Slack additionally offers posting to a channel
 * after an explicit confirmation.
 */
export function IntegrationsPanel() {
  const setSettingsOpen = useAppStore((state) => state.setSettingsOpen);
  const [kind, setKind] = useState<IntegrationKind>("linear");
  const [status, setStatus] = useState<IntegrationStatus | null>(null);
  const [items, setItems] = useState<IntegrationItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [posting, setPosting] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const load = useCallback(async (next: IntegrationKind) => {
    if (!isDesktop) {
      setStatus(null);
      setItems([]);
      setError("Integrations need the desktop app.");
      return;
    }
    setLoading(true);
    setError(null);
    setNote(null);
    try {
      const nextStatus = await backend.integrationStatus(next);
      setStatus(nextStatus);
      setItems(await backend.integrationItems(next));
    } catch (err) {
      setStatus(null);
      setItems([]);
      setError(backend.errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(kind);
  }, [kind, load]);

  const post = async (channel: IntegrationItem): Promise<void> => {
    const text = message.trim();
    if (!text) return;
    const approved = await confirmDialog({
      title: "Post to Slack",
      message: `Send this message to ${channel.title}?\n\n${text}`,
      confirmLabel: "Post message",
    });
    if (!approved) return;
    setPosting(true);
    setNote(null);
    try {
      await backend.slackPostMessage(channel.id, text);
      setMessage("");
      setNote(`Posted to ${channel.title}.`);
    } catch (err) {
      setNote(backend.errorMessage(err));
    } finally {
      setPosting(false);
    }
  };

  return (
    <div className="github-panel">
      <div className="github-tabs" role="tablist" aria-label="Services">
        {SERVICES.map((service) => (
          <button
            key={service.kind}
            role="tab"
            aria-selected={kind === service.kind}
            className={`github-tab${kind === service.kind ? " github-tab--active" : ""}`}
            onClick={() => setKind(service.kind)}
          >
            {service.label}
          </button>
        ))}
      </div>

      {loading ? <p className="git-empty">Loading…</p> : null}
      {error ? (
        <div className="git-card">
          <span className="git-stage-note">{error}</span>
          <button className="btn btn--sm" onClick={() => setSettingsOpen(true)}>
            Open Settings → Integrations
          </button>
        </div>
      ) : null}
      {!loading && !error && status ? (
        <p className="git-empty">
          Connected as {status.account || "account"}.
        </p>
      ) : null}

      {!loading && !error && items.length === 0 ? (
        <p className="git-empty">Nothing to show yet.</p>
      ) : null}

      <ul className="github-list">
        {items.map((item) => (
          <li key={item.id} className="git-card">
            {item.url ? (
              <a className="git-branch-name" href={item.url} target="_blank" rel="noreferrer">
                {item.title}
              </a>
            ) : (
              <span className="git-branch-name">{item.title}</span>
            )}
            {item.subtitle ? <span className="git-meta">{item.subtitle}</span> : null}
            {item.state ? <span className="chip">{item.state}</span> : null}
            {kind === "slack" ? (
              <button
                className="btn btn--sm"
                disabled={posting || !message.trim()}
                onClick={() => void post(item)}
              >
                Post message
              </button>
            ) : null}
          </li>
        ))}
      </ul>

      {kind === "slack" && items.length > 0 ? (
        <div className="field">
          <label className="field__label" htmlFor="slack-message">
            Message for the selected channel
          </label>
          <textarea
            id="slack-message"
            className="input"
            rows={3}
            value={message}
            onChange={(event) => setMessage(event.target.value)}
            placeholder="Write a message, then use Post message on a channel"
          />
          {note ? <span className="field__hint">{note}</span> : null}
        </div>
      ) : null}
    </div>
  );
}
