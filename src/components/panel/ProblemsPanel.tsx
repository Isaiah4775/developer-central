import { useEffect, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import * as backend from "@/services/backend";
import { useAppStore } from "@/state/store";
import type { Problem } from "@/types";

/**
 * Problems stay honest: there is no language service, so there is nothing to
 * report and the panel says exactly that instead of inventing diagnostics.
 */
export function ProblemsPanel() {
  const tabs = useAppStore((state) => state.tabs);
  const unsaved = tabs.filter((tab) => tab.content !== tab.savedContent);
  const project = useAppStore((state) => state.project);
  const openFile = useAppStore((state) => state.openFile);
  const [problems, setProblems] = useState<Problem[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = () => {
    if (!project) return;
    setBusy(true);
    setError(null);
    void backend
      .diagnoseProject()
      .then(setProblems)
      .catch((reason) => {
        setProblems([]);
        setError(backend.errorMessage(reason));
      })
      .finally(() => setBusy(false));
  };

  useEffect(() => {
    setProblems([]);
    if (project) refresh();
    // Refresh only when the project changes; the button handles later runs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project?.path]);

  return (
    <div className="output-list">
      <div className="panel-toolbar">
        <span className="panel-toolbar__title">Diagnostics</span>
        <button className="btn btn--sm" disabled={!project || busy} onClick={refresh}>
          {busy ? "Checking…" : "Run checks"}
        </button>
      </div>
      {error ? <p className="git-error">{error}</p> : null}
      {problems.length > 0 ? (
        <div className="problem-list">
          {problems.map((problem, index) => (
            <button
              className={`problem problem--${problem.severity}`}
              key={`${problem.path}-${problem.line}-${index}`}
              onClick={() => problem.path && void openFile(problem.path)}
            >
              <span className="problem__severity">{problem.severity}</span>
              <span className="problem__message">
                {problem.code ? <code className="problem__code">{problem.code}</code> : null}
                <span className="problem__message-text">{problem.message}</span>
              </span>
              <span className="problem__location">
                {problem.path ?? problem.source}
                {problem.line ? `:${problem.line}${problem.column ? `:${problem.column}` : ""}` : ""}
              </span>
            </button>
          ))}
        </div>
      ) : (
      <div className="empty-state">
        <span className="empty-state__icon">
          <Icon name="check" size={22} />
        </span>
        <span className="empty-state__title">{busy ? "Checking project" : "No problems detected"}</span>
        <span>
          Diagnostics run the project’s configured typecheck, lint, or compiler.
          {unsaved.length > 0
            ? ` ${unsaved.length} file(s) currently have unsaved changes.`
            : ""}
        </span>
      </div>
      )}
    </div>
  );
}
