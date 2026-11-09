import { useEffect } from "react";
import { Icon } from "@/components/ui/Icon";
import { useAppStore } from "@/state/store";

/**
 * Source control surface. Stage 1 reports the real branch read from `.git/HEAD`
 * and routes read-only git commands to the terminal; staging ships in Stage 5.
 */
export function GitPanel() {
  const project = useAppStore((state) => state.project);
  const git = useAppStore((state) => state.git);
  const refreshGit = useAppStore((state) => state.refreshGit);
  const showPanel = useAppStore((state) => state.showPanel);
  const runTerminal = useAppStore((state) => state.runTerminal);

  useEffect(() => {
    if (project) void refreshGit();
  }, [project, refreshGit]);

  const run = (command: string) => {
    showPanel("terminal");
    void runTerminal(command);
  };

  if (!project) {
    return (
      <div className="empty-state">
        <span className="empty-state__icon">
          <Icon name="git" size={24} />
        </span>
        <span className="empty-state__title">No project open</span>
        <span>Open a project to inspect its git branch.</span>
      </div>
    );
  }

  return (
    <div className="git-panel">
      <div className="panel-heading" style={{ padding: "0 2px" }}>
        <span className="panel-heading__title">Source control</span>
        <button
          className="icon-button"
          title="Refresh"
          aria-label="Refresh git status"
          onClick={() => void refreshGit()}
        >
          <Icon name="refresh" size={13} />
        </button>
      </div>

      {!git?.isRepo ? (
        <div className="git-card">
          <span className="git-meta">No git repository in this folder.</span>
          <span className="git-stage-note">
            Run <span className="mono">git init</span> in your terminal, then refresh.
          </span>
        </div>
      ) : (
        <div className="git-card">
          <div className="git-branch">
            <Icon name="git" size={14} />
            {git.branch ?? "Detached HEAD"}
          </div>
          <div className="git-meta">
            <span>{git.head ? `HEAD ${git.head}` : "No commits yet"}</span>
            <span className="truncate">{project.name}</span>
          </div>
          <div className="git-actions">
            <button className="btn btn--sm" onClick={() => run("git status")}>
              Status
            </button>
            <button className="btn btn--sm" onClick={() => run("git log --oneline -20")}>
              Log
            </button>
            <button className="btn btn--sm" onClick={() => run("git branch")}>
              Branches
            </button>
          </div>
        </div>
      )}

      <p className="git-stage-note">
        Staging, diffs and commits arrive in Stage 5. Until then these buttons run
        read-only git commands in the terminal.
      </p>
    </div>
  );
}
