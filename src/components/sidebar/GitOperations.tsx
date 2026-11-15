import { useState } from "react";
import * as backend from "@/services/backend";
import { confirmDialog } from "@/state/dialogs";
import type { GitBranches, GitStatus } from "@/types";

interface GitOperationsProps {
  status: GitStatus;
  branches: GitBranches | null;
  conflicts: string[];
  stashes: string[];
  disabled: boolean;
  onRun: (label: string, action: () => Promise<string>) => Promise<boolean>;
}

/**
 * Stage 5 operations that go beyond the core commit loop: fetch, merge,
 * rebase, branch deletion, stash, and aborting an unfinished merge or rebase.
 * Destructive steps ask for confirmation first.
 */
export function GitOperations({
  status,
  branches,
  conflicts,
  stashes,
  disabled,
  onRun,
}: GitOperationsProps) {
  const [target, setTarget] = useState("");
  const [stashMessage, setStashMessage] = useState("");
  const others = (branches?.local ?? []).filter((branch) => branch !== status.branch);
  const hasTarget = target !== "" && others.includes(target);

  const deleteBranch = async (): Promise<void> => {
    if (!hasTarget) return;
    const ok = await confirmDialog({
      title: `Delete branch ${target}?`,
      message: "Git refuses to delete a branch with unmerged commits unless you force it.",
      confirmLabel: "Delete branch",
      danger: true,
    });
    if (!ok) return;
    const branch = target;
    setTarget("");
    const deleted = await onRun("branch", () => backend.gitDeleteBranch(branch, false));
    if (deleted) return;
    // git -d refuses unmerged work; force only after a second, explicit yes.
    const force = await confirmDialog({
      title: `Force delete ${branch}?`,
      message: `${branch} has commits that are not merged anywhere else. Forcing the delete discards them.`,
      confirmLabel: "Force delete",
      danger: true,
    });
    if (force) await onRun("branch", () => backend.gitDeleteBranch(branch, true));
  };

  const dropStash = async (entry: string, index: number): Promise<void> => {
    const ok = await confirmDialog({
      title: "Drop this stash?",
      message: `${entry}\n\nThe stashed changes are discarded for good.`,
      confirmLabel: "Drop stash",
      danger: true,
    });
    if (ok) await onRun("stash", () => backend.gitStashAction("drop", index));
  };

  return (
    <div className="git-ops">
      {conflicts.length > 0 ? (
        <div className="git-conflicts" role="alert">
          <span>
            {conflicts.length} conflicted file{conflicts.length === 1 ? "" : "s"}: resolve them in
            the editor, stage them, then commit.
          </span>
          <ul className="mono">
            {conflicts.map((path) => (
              <li key={path}>{path}</li>
            ))}
          </ul>
          <button
            className="btn btn--sm"
            disabled={disabled}
            onClick={() => void onRun("abort", () => backend.gitAbortOperation())}
          >
            Abort merge or rebase
          </button>
        </div>
      ) : null}

      <div className="git-ops__row">
        <button
          className="btn btn--sm"
          disabled={disabled}
          onClick={() => void onRun("fetch", () => backend.gitFetch())}
          title="git fetch --prune"
        >
          Fetch
        </button>
        <label className="sr-only" htmlFor="git-ops-target">
          Branch to merge, rebase onto, or delete
        </label>
        <select
          id="git-ops-target"
          className="select git-branchbar__select"
          value={target}
          disabled={disabled || others.length === 0}
          onChange={(event) => setTarget(event.target.value)}
        >
          <option value="">{others.length === 0 ? "No other branches" : "Other branch…"}</option>
          {others.map((branch) => (
            <option key={branch} value={branch}>
              {branch}
            </option>
          ))}
        </select>
        <button
          className="btn btn--sm"
          disabled={disabled || !hasTarget}
          onClick={() => {
            const branch = target;
            void onRun("merge", () => backend.gitMerge(branch));
          }}
          title="git merge <branch>"
        >
          Merge
        </button>
        <button
          className="btn btn--sm"
          disabled={disabled || !hasTarget}
          onClick={() => {
            const branch = target;
            void onRun("rebase", () => backend.gitRebase(branch));
          }}
          title="git rebase <branch>"
        >
          Rebase
        </button>
        <button
          className="btn btn--sm btn--danger"
          disabled={disabled || !hasTarget}
          onClick={() => void deleteBranch()}
          title="git branch -d <branch>"
        >
          Delete
        </button>
      </div>

      <div className="git-ops__row">
        <input
          className="input git-branchbar__new"
          value={stashMessage}
          placeholder="Stash message (optional)"
          spellCheck={false}
          disabled={disabled}
          onChange={(event) => setStashMessage(event.target.value)}
        />
        <button
          className="btn btn--sm"
          disabled={disabled || status.staged.length + status.unstaged.length + status.untracked.length === 0}
          onClick={() => {
            const message = stashMessage.trim();
            setStashMessage("");
            void onRun("stash", () => backend.gitStashPush(message));
          }}
        >
          Stash changes
        </button>
      </div>

      {stashes.length > 0 ? (
        <ul className="git-stash" aria-label="Stashes">
          {stashes.map((entry, index) => (
            <li key={entry} className="git-stash__item">
              <span className="truncate mono" title={entry}>
                {entry}
              </span>
              <button
                className="btn btn--sm"
                disabled={disabled}
                onClick={() => void onRun("stash", () => backend.gitStashAction("apply", index))}
              >
                Apply
              </button>
              <button
                className="btn btn--sm"
                disabled={disabled}
                onClick={() => void onRun("stash", () => backend.gitStashAction("pop", index))}
              >
                Pop
              </button>
              <button
                className="btn btn--sm btn--ghost"
                disabled={disabled}
                onClick={() => void dropStash(entry, index)}
              >
                Drop
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
