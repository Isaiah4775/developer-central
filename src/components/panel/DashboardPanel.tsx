import { useEffect, useMemo, useState } from "react";
import * as backend from "@/services/backend";
import { summarizeUsage } from "@/lib/ai/analytics";
import { formatTokens, formatUsd } from "@/lib/ai/cost";
import { useAiStore } from "@/state/aiStore";
import { useAppStore } from "@/state/store";
import type { DockerStatus, EnvironmentReport, GitStatus } from "@/types";

/**
 * Project overview: everything the other panels know, in one read-only place.
 * Each figure comes from the real backend; a section that cannot load says why
 * instead of showing a placeholder.
 */
export function DashboardPanel() {
  const project = useAppStore((state) => state.project);
  const tabs = useAppStore((state) => state.tabs);
  const conversations = useAiStore((state) => state.conversations);
  const [git, setGit] = useState<GitStatus | null>(null);
  const [environment, setEnvironment] = useState<EnvironmentReport | null>(null);
  const [docker, setDocker] = useState<DockerStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setGit(null);
    setEnvironment(null);
    setDocker(null);
    setError(null);
    if (!project) return;
    void (async () => {
      const results = await Promise.allSettled([
        backend.gitStatusFull(),
        backend.environmentReport(),
        backend.dockerStatus(),
      ]);
      if (cancelled) return;
      const [gitResult, envResult, dockerResult] = results;
      if (gitResult.status === "fulfilled") setGit(gitResult.value);
      if (envResult.status === "fulfilled") setEnvironment(envResult.value);
      if (dockerResult.status === "fulfilled") setDocker(dockerResult.value);
      const failed = results.find(
        (result): result is PromiseRejectedResult => result.status === "rejected",
      );
      if (failed) setError(backend.errorMessage(failed.reason));
    })();
    return () => {
      cancelled = true;
    };
  }, [project]);

  const usage = useMemo(() => summarizeUsage(conversations), [conversations]);

  if (!project) {
    return (
      <div className="dashboard">
        <p className="git-empty">Open a project to see its dashboard.</p>
      </div>
    );
  }

  const changes = git ? git.staged.length + git.unstaged.length + git.untracked.length : null;
  const found = environment?.toolchains.filter((tool) => tool.version) ?? [];

  return (
    <div className="dashboard">
      <section className="dashboard__grid" aria-label="Project summary">
        <div className="dashboard__card">
          <h3 className="dashboard__title">Project</h3>
          <p className="dashboard__value truncate" title={project.name}>
            {project.name}
          </p>
          <p className="git-meta truncate" title={project.path}>
            {project.path}
          </p>
          <p className="git-meta">{tabs.length} open tab{tabs.length === 1 ? "" : "s"}</p>
        </div>

        <div className="dashboard__card">
          <h3 className="dashboard__title">Source control</h3>
          {!git ? (
            <p className="git-meta">Reading…</p>
          ) : !git.isRepo ? (
            <p className="git-meta">Not a git repository.</p>
          ) : (
            <>
              <p className="dashboard__value">{git.branch ?? "detached HEAD"}</p>
              <p className="git-meta">
                {changes === 0 ? "No changes" : `${changes} change${changes === 1 ? "" : "s"}`}
                {git.ahead || git.behind ? ` · ↑${git.ahead} ↓${git.behind}` : ""}
              </p>
            </>
          )}
        </div>

        <div className="dashboard__card">
          <h3 className="dashboard__title">Environment</h3>
          {!environment ? (
            <p className="git-meta">Detecting…</p>
          ) : (
            <>
              <p className="dashboard__value">
                {environment.projectTypes.length > 0
                  ? environment.projectTypes.join(", ")
                  : "No known project files"}
              </p>
              <p className="git-meta">
                {found.length > 0
                  ? found.map((tool) => tool.name).join(", ")
                  : "No toolchains detected"}
              </p>
            </>
          )}
        </div>

        <div className="dashboard__card">
          <h3 className="dashboard__title">Docker</h3>
          {!docker ? (
            <p className="git-meta">Checking…</p>
          ) : (
            <>
              <p className="dashboard__value">
                {docker.running ? "Engine running" : docker.installed ? "Engine stopped" : "Not installed"}
              </p>
              <p className="git-meta truncate" title={docker.message}>
                {docker.message}
              </p>
            </>
          )}
        </div>

        <div className="dashboard__card">
          <h3 className="dashboard__title">AI usage</h3>
          <p className="dashboard__value">{formatUsd(usage.cost)}</p>
          <p className="git-meta">
            {usage.replies} repl{usage.replies === 1 ? "y" : "ies"} ·{" "}
            {formatTokens(usage.usage.inputTokens + usage.usage.outputTokens)} tokens
          </p>
        </div>
      </section>

      {error ? <p className="git-error">{error}</p> : null}
      <p className="git-meta">Figures refresh when the panel opens.</p>
    </div>
  );
}
