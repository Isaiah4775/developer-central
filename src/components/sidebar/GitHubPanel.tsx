import { useCallback, useEffect, useState } from "react";
import * as backend from "@/services/backend";
import { confirmDialog, promptDialog } from "@/state/dialogs";
import { useAppStore } from "@/state/store";
import type { GitHubItem, GitHubStatus } from "@/types";

type Tab = "pulls" | "issues";

/**
 * Pull requests and issues for the open repository, read through the user's
 * `gh` CLI. Nothing is stored here; when `gh` is missing or signed out, the
 * panel explains how to fix it instead of failing silently.
 */
export function GitHubPanel() {
  const [status, setStatus] = useState<GitHubStatus | null>(null);
  const [tab, setTab] = useState<Tab>("pulls");
  const [items, setItems] = useState<GitHubItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const project = useAppStore((state) => state.project);

  const askText = async (title: string, label: string): Promise<string | null> =>
    promptDialog({ title, label, placeholder: label });

  const createItem = async (kind: Tab) => {
    const title = await askText(
      kind === "pulls" ? "New pull request" : "New issue",
      "Title",
    );
    if (!title) return;
    const body = await askText("Description", "Description");
    if (!body) return;
    setLoading(true);
    setError(null);
    setFeedback(null);
    try {
      const result =
        kind === "pulls"
          ? await backend.githubCreatePullRequest(title, body)
          : await backend.githubCreateIssue(title, body);
      await loadItems(kind);
      setFeedback(result.trim());
    } catch (reason) {
      setError(backend.errorMessage(reason));
    } finally {
      setLoading(false);
    }
  };

  const comment = async (item: GitHubItem) => {
    const body = await askText(`Comment on #${item.number}`, "Comment");
    if (!body) return;
    setFeedback(null);
    try {
      const result =
        tab === "pulls"
          ? await backend.githubCommentPullRequest(item.number, body)
          : await backend.githubCommentIssue(item.number, body);
      setFeedback(result.trim());
    } catch (reason) {
      setError(backend.errorMessage(reason));
    }
  };

  const merge = async (item: GitHubItem) => {
    const approved = await confirmDialog({
      title: `Merge #${item.number}?`,
      message: "This uses GitHub's merge commit action and deletes the remote branch.",
      confirmLabel: "Merge pull request",
      danger: true,
    });
    if (!approved) return;
    try {
      const result = await backend.githubMergePullRequest(item.number);
      await loadItems("pulls");
      setFeedback(result.trim());
    } catch (reason) {
      setError(backend.errorMessage(reason));
    }
  };

  const approve = async (item: GitHubItem) => {
    try {
      setFeedback((await backend.githubReviewPullRequest(item.number, true)).trim());
    } catch (reason) {
      setError(backend.errorMessage(reason));
    }
  };

  const loadItems = useCallback(async (next: Tab) => {
    setLoading(true);
    setError(null);
    setFeedback(null);
    try {
      setItems(next === "pulls" ? await backend.githubPullRequests() : await backend.githubIssues());
    } catch (err) {
      setItems([]);
      setError(backend.errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void backend
      .githubStatus()
      .then((result) => {
        if (!cancelled) setStatus(result);
      })
      .catch((err: unknown) => {
        if (!cancelled) setStatus({ installed: false, authenticated: false, message: backend.errorMessage(err) });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (status?.authenticated) void loadItems(tab);
  }, [status, tab, loadItems]);

  if (!status) {
    return <p className="git-empty">Checking GitHub…</p>;
  }

  if (!status.authenticated) {
    return (
      <div className="git-card">
        <span className="git-meta">GitHub is not available.</span>
        <span className="git-stage-note">{status.message}</span>
        <span className="git-stage-note">
          Run <span className="mono">gh auth login</span> in the terminal, then reopen this panel.
        </span>
      </div>
    );
  }

  return (
    <div className="github-panel">
      <div className="git-ops__row" role="tablist" aria-label="GitHub items">
        {(["pulls", "issues"] as const).map((value) => (
          <button
            key={value}
            role="tab"
            aria-selected={tab === value}
            className={`btn btn--sm${tab === value ? " btn--primary" : ""}`}
            onClick={() => setTab(value)}
          >
            {value === "pulls" ? "Pull requests" : "Issues"}
          </button>
        ))}
        <span className="spacer" />
        <button className="btn btn--sm btn--primary" disabled={loading || !project} onClick={() => void createItem(tab)}>
          New {tab === "pulls" ? "PR" : "issue"}
        </button>
        <button className="btn btn--sm" disabled={loading} onClick={() => void loadItems(tab)}>
          Refresh
        </button>
      </div>

      {error ? <p className="git-error">{error}</p> : null}
      {feedback ? <p className="git-success">{feedback}</p> : null}
      {loading ? <p className="git-busy">Loading…</p> : null}
      {!loading && !error && items.length === 0 ? (
        <p className="git-empty">No open {tab === "pulls" ? "pull requests" : "issues"}.</p>
      ) : null}

      <ul className="github-list" aria-label={tab === "pulls" ? "Pull requests" : "Issues"}>
        {items.map((item) => (
          <li key={item.number} className="github-list__item">
            <div className="github-list__main">
              <a href={item.url} target="_blank" rel="noreferrer" className="truncate">
                #{item.number} {item.title}
              </a>
              <div className="github-list__actions">
                <button className="btn btn--sm" onClick={() => void comment(item)}>Comment</button>
                {tab === "pulls" ? (
                  <>
                    <button className="btn btn--sm" onClick={() => void approve(item)}>Approve</button>
                    <button className="btn btn--sm btn--danger" onClick={() => void merge(item)}>Merge</button>
                  </>
                ) : null}
              </div>
            </div>
            <span className="git-meta">
              {item.author ? `${item.author} · ` : ""}
              {item.state.toLowerCase()}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
