import { useCallback, useEffect, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { GitOperations } from "@/components/sidebar/GitOperations";
import * as backend from "@/services/backend";
import { confirmDialog } from "@/state/dialogs";
import { useAppStore } from "@/state/store";
import type { GitBranches, GitStatus } from "@/types";

type Selection = { path: string; staged: boolean };

const LETTERS: Record<string, string> = {
  modified: "M",
  added: "A",
  deleted: "D",
  renamed: "R",
  copied: "C",
  conflict: "U",
  typechange: "T",
  changed: "•",
};

function ChangeRow({
  path,
  status,
  staged,
  active,
  disabled,
  onOpen,
  onStage,
  onUnstage,
  onDiscard,
}: {
  path: string;
  status: string;
  staged: boolean;
  active: boolean;
  disabled: boolean;
  onOpen: () => void;
  onStage: () => void;
  onUnstage: () => void;
  onDiscard: () => void;
}) {
  return (
    <div className={`git-file ${active ? "git-file--active" : ""}`.trim()}>
      <button className="git-file__open" onClick={onOpen} title={`Show the diff for ${path}`}>
        <span className={`git-file__letter git-file__letter--${status.replace(/\s+/g, "")}`}>
          {LETTERS[status] ?? "•"}
        </span>
        <span className="git-file__path truncate">{path}</span>
        <span className="git-file__status">{status}</span>
      </button>
      {staged ? (
        <button
          className="icon-button"
          onClick={onUnstage}
          disabled={disabled}
          title="Unstage"
          aria-label={`Unstage ${path}`}
        >
          <Icon name="close" size={13} />
        </button>
      ) : (
        <button
          className="icon-button"
          onClick={onStage}
          disabled={disabled}
          title="Stage"
          aria-label={`Stage ${path}`}
        >
          <Icon name="plus" size={13} />
        </button>
      )}
      <button
        className="icon-button"
        onClick={onDiscard}
        disabled={disabled}
        title={staged ? "Unstage before discarding" : "Discard changes"}
        aria-label={`Discard changes in ${path}`}
      >
        <Icon name="trash" size={13} />
      </button>
    </div>
  );
}

/**
 * Source control. Everything here is backed by real git: status, per-file
 * diffs, staging, commits, branch switching and push/pull. Destructive actions
 * ask first and name the exact path.
 */
export function GitPanel() {
  const project = useAppStore((state) => state.project);
  const refreshGit = useAppStore((state) => state.refreshGit);
  const refreshTree = useAppStore((state) => state.refreshTree);
  const toast = useAppStore((state) => state.toast);

  const [status, setStatus] = useState<GitStatus | null>(null);
  const [branches, setBranches] = useState<GitBranches | null>(null);
  const [conflicts, setConflicts] = useState<string[]>([]);
  const [stashes, setStashes] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  const [newBranch, setNewBranch] = useState("");
  const [selection, setSelection] = useState<Selection | null>(null);
  const [diff, setDiff] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!project) {
      setStatus(null);
      setBranches(null);
      return;
    }
    try {
      const [nextStatus, nextBranches, nextConflicts, nextStashes] = await Promise.all([
        backend.gitStatusFull(),
        backend.gitBranches(),
        backend.gitConflicts(),
        backend.gitStashList(),
      ]);
      setStatus(nextStatus);
      setBranches(nextBranches);
      setConflicts(nextConflicts);
      setStashes(nextStashes);
      setError(null);
    } catch (err) {
      setStatus(null);
      setError(backend.errorMessage(err));
    }
  }, [project]);

  useEffect(() => {
    void load();
  }, [load]);

  /** Runs one git action and reports whether it succeeded, so callers can
   * offer a follow-up step (for example force-deleting a branch). */
  const perform = async (label: string, action: () => Promise<string>): Promise<boolean> => {
    setBusy(label);
    setError(null);
    try {
      const result = await action();
      const first = result.trim().split("\n")[0];
      if (first) toast("success", first);
      await load();
      await refreshGit();
      await refreshTree();
      return true;
    } catch (err) {
      setError(backend.errorMessage(err));
      return false;
    } finally {
      setBusy(null);
    }
  };

  const openDiff = async (next: Selection): Promise<void> => {
    setSelection(next);
    setDiff("Loading…");
    try {
      setDiff(await backend.gitDiff(next.path, next.staged));
    } catch (err) {
      setDiff(backend.errorMessage(err));
    }
  };

  const discard = async (path: string, untracked: boolean): Promise<void> => {
    const ok = await confirmDialog({
      title: untracked ? "Delete this file?" : "Discard these changes?",
      message: `${path}\n\n${
        untracked
          ? "This untracked file is deleted from disk."
          : "Every uncommitted change in this file is lost."
      }`,
      confirmLabel: untracked ? "Delete file" : "Discard",
      danger: true,
    });
    if (!ok) return;
    await perform("discard", () => backend.gitDiscard([path], untracked));
    if (selection?.path === path) {
      setSelection(null);
      setDiff("");
    }
  };

  if (!project) {
    return (
      <div className="empty-state">
        <span className="empty-state__icon">
          <Icon name="git" size={24} />
        </span>
        <span className="empty-state__title">No project open</span>
        <span>Open a project to inspect and commit its changes.</span>
      </div>
    );
  }

  if (error && !status) {
    return (
      <div className="empty-state">
        <span className="empty-state__title">Source control unavailable</span>
        <span>{error}</span>
        <button className="btn btn--sm" onClick={() => void load()}>
          Try again
        </button>
      </div>
    );
  }

  if (status && !status.isRepo) {
    return (
      <div className="git-panel">
        <div className="git-card">
          <span className="git-meta">No git repository in this folder.</span>
          <span className="git-stage-note">
            Run <span className="mono">git init</span> in the terminal, then refresh.
          </span>
        </div>
      </div>
    );
  }

  if (!status) {
    return <div className="empty-state">Reading the repository…</div>;
  }

  const disabled = busy !== null;
  const total = status.staged.length + status.unstaged.length + status.untracked.length;

  return (
    <div className="git-panel">
      <div className="git-branchbar">
        <Icon name="git" size={13} />
        <select
          className="select git-branchbar__select"
          aria-label="Current branch"
          value={status.branch ?? ""}
          disabled={disabled}
          onChange={(event) => {
            const branch = event.target.value;
            if (branch && branch !== status.branch) {
              void perform("branch", () => backend.gitCheckout(branch));
            }
          }}
        >
          {status.branch ? null : <option value="">Detached HEAD</option>}
          {(branches?.local ?? []).map((branch) => (
            <option key={branch} value={branch}>
              {branch}
            </option>
          ))}
        </select>
        <input
          className="input git-branchbar__new"
          value={newBranch}
          placeholder="New branch"
          spellCheck={false}
          disabled={disabled}
          onChange={(event) => setNewBranch(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            const name = newBranch.trim();
            if (!name) return;
            setNewBranch("");
            void perform("branch", () => backend.gitCreateBranch(name));
          }}
        />
        <button
          className="btn btn--sm"
          disabled={disabled || !newBranch.trim()}
          onClick={() => {
            const name = newBranch.trim();
            if (!name) return;
            setNewBranch("");
            void perform("branch", () => backend.gitCreateBranch(name));
          }}
        >
          Create
        </button>
        <span className="spacer" />
        <button
          className="btn btn--sm"
          disabled={disabled}
          onClick={() => void perform("pull", () => backend.gitPull())}
          title="git pull --ff-only"
        >
          Pull{status.behind > 0 ? ` ${status.behind}` : ""}
        </button>
        <button
          className="btn btn--sm btn--primary"
          disabled={disabled}
          onClick={() => void perform("push", () => backend.gitPush())}
          title="git push"
        >
          Push{status.ahead > 0 ? ` ${status.ahead}` : ""}
        </button>
      </div>

      <GitOperations
        status={status}
        branches={branches}
        conflicts={conflicts}
        stashes={stashes}
        disabled={disabled}
        onRun={(label, action) => perform(label, action)}
      />

      {error ? <p className="git-error">{error}</p> : null}
      {busy ? <p className="git-busy">{busy}…</p> : null}

      <div className="git-body">
        <div className="git-sections">
          <section className="git-section">
            <header className="git-section__head">
              <span>Staged changes</span>
              <span className="git-count">{status.staged.length}</span>
            </header>
            {status.staged.length === 0 ? (
              <p className="git-empty">Nothing staged.</p>
            ) : (
              status.staged.map((change) => (
                <ChangeRow
                  key={`staged-${change.path}`}
                  path={change.path}
                  status={change.status}
                  staged
                  active={selection?.path === change.path && selection.staged}
                  disabled={disabled}
                  onOpen={() => void openDiff({ path: change.path, staged: true })}
                  onStage={() => undefined}
                  onUnstage={() =>
                    void perform("unstage", () => backend.gitUnstage([change.path]))
                  }
                  onDiscard={() =>
                    toast("info", "Unstage the file before discarding its changes.")
                  }
                />
              ))
            )}
          </section>

          <section className="git-section">
            <header className="git-section__head">
              <span>Changes</span>
              <span className="git-count">{status.unstaged.length}</span>
            </header>
            {status.unstaged.length === 0 ? (
              <p className="git-empty">No unstaged changes.</p>
            ) : (
              status.unstaged.map((change) => (
                <ChangeRow
                  key={`unstaged-${change.path}`}
                  path={change.path}
                  status={change.status}
                  staged={false}
                  active={selection?.path === change.path && !selection.staged}
                  disabled={disabled}
                  onOpen={() => void openDiff({ path: change.path, staged: false })}
                  onStage={() => void perform("stage", () => backend.gitStage([change.path]))}
                  onUnstage={() => undefined}
                  onDiscard={() => void discard(change.path, false)}
                />
              ))
            )}
          </section>

          {status.untracked.length > 0 ? (
            <section className="git-section">
              <header className="git-section__head">
                <span>Untracked</span>
                <span className="git-count">{status.untracked.length}</span>
              </header>
              {status.untracked.map((path) => (
                <ChangeRow
                  key={`untracked-${path}`}
                  path={path}
                  status="added"
                  staged={false}
                  active={selection?.path === path}
                  disabled={disabled}
                  onOpen={() => void openDiff({ path, staged: false })}
                  onStage={() => void perform("stage", () => backend.gitStage([path]))}
                  onUnstage={() => undefined}
                  onDiscard={() => void discard(path, true)}
                />
              ))}
            </section>
          ) : null}

          {total === 0 ? (
            <p className="git-clean">Working tree clean.</p>
          ) : null}
        </div>

        <div className="git-detail">
          {selection ? (
            <>
              <header className="git-detail__head">
                <span className="truncate mono">{selection.path}</span>
                <span className="chip">{selection.staged ? "staged" : "working tree"}</span>
              </header>
              <pre className="git-diff">{diff || "No textual diff."}</pre>
            </>
          ) : (
            <p className="git-empty">Select a file to see its diff.</p>
          )}
        </div>
      </div>

      <div className="git-commit">
        <textarea
          className="input git-commit__message"
          value={message}
          placeholder="Commit message"
          rows={2}
          spellCheck={false}
          disabled={disabled}
          onChange={(event) => setMessage(event.target.value)}
          onKeyDown={(event) => {
            if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
              event.preventDefault();
              const text = message.trim();
              if (!text) return;
              setMessage("");
              void perform("commit", () => backend.gitCommit(text));
            }
          }}
        />
        <button
          className="btn btn--sm btn--primary"
          disabled={disabled || !message.trim() || status.staged.length === 0}
          onClick={() => {
            const text = message.trim();
            if (!text) return;
            setMessage("");
            void perform("commit", () => backend.gitCommit(text));
          }}
          title="Commit the staged changes (⌘⏎)"
        >
          Commit {status.staged.length > 0 ? `(${status.staged.length})` : ""}
        </button>
      </div>
    </div>
  );
}
