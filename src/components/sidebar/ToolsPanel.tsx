import { useCallback, useEffect, useState } from "react";
import * as backend from "@/services/backend";
import type { DockerContainer, DockerStatus, EditorInfo, EnvironmentReport } from "@/types";

/**
 * Editors, Docker and environment detection for the open project. Each
 * section reads from the machine when it loads and shows the real error when a
 * check fails.
 */
export function ToolsPanel() {
  return (
    <div className="tools-panel">
      <EditorSection />
      <DockerSection />
      <EnvironmentSection />
    </div>
  );
}

function EditorSection() {
  const [editors, setEditors] = useState<EditorInfo[] | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    void backend
      .editorsList()
      .then(setEditors)
      .catch((err: unknown) => setMessage(backend.errorMessage(err)));
  }, []);

  const open = async (editor: EditorInfo) => {
    setMessage(null);
    try {
      setMessage(await backend.editorOpen(editor.id));
    } catch (err) {
      setMessage(backend.errorMessage(err));
    }
  };

  return (
    <section className="tools-section" aria-labelledby="tools-editors">
      <h3 id="tools-editors" className="tools-section__title">Open in editor</h3>
      {editors === null ? <p className="git-busy">Checking editors…</p> : null}
      <div className="git-ops__row">
        {editors?.map((editor) => (
          <button
            key={editor.id}
            className="btn btn--sm"
            disabled={!editor.available}
            title={editor.available ? `Open in ${editor.name}` : `${editor.name} is not on your PATH`}
            onClick={() => void open(editor)}
          >
            {editor.name}
          </button>
        ))}
      </div>
      {editors && !editors.some((e) => e.available) ? (
        <p className="git-stage-note">No supported editor command was found on your PATH.</p>
      ) : null}
      {message ? <p className="git-stage-note" role="status">{message}</p> : null}
    </section>
  );
}

function DockerSection() {
  const [status, setStatus] = useState<DockerStatus | null>(null);
  const [containers, setContainers] = useState<DockerContainer[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const next = await backend.dockerStatus();
      setStatus(next);
      if (next.running) {
        setContainers(await backend.dockerContainers());
      } else {
        setContainers([]);
      }
    } catch (err) {
      setError(backend.errorMessage(err));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const act = async (container: DockerContainer, action: "start" | "stop") => {
    setBusyId(container.id);
    setError(null);
    try {
      await backend.dockerContainerAction(container.id, action);
      await load();
    } catch (err) {
      setError(backend.errorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="tools-section" aria-labelledby="tools-docker">
      <h3 id="tools-docker" className="tools-section__title">Docker</h3>
      {status === null && !error ? <p className="git-busy">Checking Docker…</p> : null}
      {status ? <p className="git-stage-note">{status.message}</p> : null}
      {error ? <p className="git-error">{error}</p> : null}
      {containers.length > 0 ? (
        <ul className="github-list" aria-label="Docker containers">
          {containers.map((container) => {
            const running = container.state === "running";
            return (
              <li key={container.id} className="github-list__item tools-row">
                <span className="truncate">
                  {container.name} <span className="git-meta">{container.image} · {container.status}</span>
                </span>
                <button
                  className="btn btn--sm"
                  disabled={busyId === container.id}
                  onClick={() => void act(container, running ? "stop" : "start")}
                >
                  {running ? "Stop" : "Start"}
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
      {status?.running && containers.length === 0 && !error ? (
        <p className="git-empty">No containers found.</p>
      ) : null}
      <button className="btn btn--sm" onClick={() => void load()}>Refresh Docker</button>
    </section>
  );
}

function EnvironmentSection() {
  const [report, setReport] = useState<EnvironmentReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void backend
      .environmentReport()
      .then(setReport)
      .catch((err: unknown) => setError(backend.errorMessage(err)));
  }, []);

  return (
    <section className="tools-section" aria-labelledby="tools-env">
      <h3 id="tools-env" className="tools-section__title">Environment</h3>
      {error ? <p className="git-error">{error}</p> : null}
      {!report && !error ? <p className="git-busy">Detecting…</p> : null}
      {report ? (
        <>
          <p className="git-stage-note">
            Project: {report.projectTypes.length > 0 ? report.projectTypes.join(", ") : "no known project files"}
          </p>
          <ul className="github-list" aria-label="Installed toolchains">
            {report.toolchains.map((tool) => (
              <li key={tool.id} className="github-list__item tools-row">
                <span>{tool.name}</span>
                <span className="git-meta">{tool.version ?? "not found"}</span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}
