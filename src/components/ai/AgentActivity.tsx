import { useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { MarkdownView } from "@/components/ai/MarkdownView";
import { diffHunks, diffLines, diffStats } from "@/lib/diff";
import { isAgentBusy, useAgentStore, type AgentStatus, type AgentStep } from "@/state/agentStore";
import { useAiStore } from "@/state/aiStore";

const STATUS_LABEL: Record<AgentStatus, string> = {
  idle: "Idle",
  routing: "Choosing a model",
  thinking: "Planning",
  acting: "Working",
  awaiting: "Waiting for you",
  stopped: "Stopped",
  finished: "Finished",
  failed: "Failed",
};

const STEP_LABEL: Record<AgentStep["status"], string> = {
  running: "running",
  done: "done",
  failed: "failed",
  rejected: "rejected",
  awaiting: "approval",
};

/** Read-only diff of a staged change, using the same styling as edit cards. */
function DiffPreview({ before, after }: { before: string | null; after: string }) {
  const lines = diffLines(before ?? "", after);
  const stats = diffStats(lines);
  return (
    <div className="agent-diff">
      <div className="agent-diff__stats mono">
        +{stats.added} −{stats.removed}
      </div>
      <div className="edit-diff" role="group" aria-label="Proposed change">
        {diffHunks(lines).map((hunk, index) => (
          <div className="edit-diff__hunk" key={index}>
            <div className="edit-diff__range">
              @@ -{hunk.oldStart} +{hunk.newStart} @@
            </div>
            {hunk.lines.map((line, lineIndex) => (
              <div
                key={lineIndex}
                className={`edit-diff__line edit-diff__line--${line.kind}`}
              >
                <span className="edit-diff__no">{line.oldLine ?? ""}</span>
                <span className="edit-diff__no">{line.newLine ?? ""}</span>
                <span className="edit-diff__marker">
                  {line.kind === "add" ? "+" : line.kind === "remove" ? "−" : " "}
                </span>
                <span className="edit-diff__text">{line.text || " "}</span>
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * The agent's activity surface: what it is doing now, every tool call it made,
 * any change waiting for approval, and a way to stop or undo the run.
 */
export function AgentActivity() {
  const agent = useAgentStore();
  const activeId = useAiStore((state) => state.activeId);
  const [openId, setOpenId] = useState<string | null>(null);
  const busy = isAgentBusy(agent.status);

  if (!agent.task && agent.status === "idle") return null;
  // A run belongs to the chat it was started in.
  if (agent.chatId && agent.chatId !== activeId) return null;

  const applied = agent.changes.filter((change) => change.applied);

  return (
    <section className="agent" aria-label="Agent activity">
      <header className="agent__head">
        <Icon name="sparkles" size={12} />
        <span className="agent__title">Agent</span>
        <span className={`agent__status agent__status--${agent.status}`}>
          {STATUS_LABEL[agent.status]}
        </span>
        <span className="spacer" />
        {applied.length > 0 ? (
          <button
            className="btn btn--sm btn--ghost"
            onClick={() => void agent.undoAll()}
            title="Restore every file this run changed"
          >
            Undo {applied.length}
          </button>
        ) : null}
        {busy ? (
          <button className="btn btn--sm btn--danger" onClick={agent.stop} title="Stop the agent">
            Stop
          </button>
        ) : (
          <button
            className="icon-button agent__close"
            onClick={agent.reset}
            title="Dismiss this run"
            aria-label="Dismiss agent activity"
          >
            <Icon name="close" size={13} />
          </button>
        )}
      </header>

      {agent.task ? <p className="agent__task">{agent.task}</p> : null}
      {agent.provider ? (
        <p className="agent__meta mono">
          {agent.provider.label} · {agent.provider.model}
        </p>
      ) : null}
      {agent.error ? (
        <p className="agent__error" role="alert">
          {agent.error}
        </p>
      ) : null}

      {agent.approval ? (
        <div className="agent__approval" role="alertdialog" aria-label={agent.approval.title}>
          <div className="agent__approval-head">
            <Icon name="alert" size={12} />
            <span>{agent.approval.title}</span>
          </div>
          {agent.approval.after !== undefined ? (
            <DiffPreview before={agent.approval.before} after={agent.approval.after} />
          ) : (
            <p className="agent__approval-note">
              Deleting this file removes {agent.approval.before?.split("\n").length ?? 0} lines. It
              can be restored with Undo.
            </p>
          )}
          <div className="agent__approval-actions">
            <button className="btn btn--sm btn--primary" onClick={agent.approve}>
              {agent.approval.kind === "edit" ? "Apply" : "Delete"}
            </button>
            <button className="btn btn--sm btn--ghost" onClick={agent.reject}>
              Reject
            </button>
          </div>
        </div>
      ) : null}

      {agent.steps.length > 0 ? (
        <ol className="agent__steps">
          {agent.steps.map((step) => {
            const open = openId === step.id || step.status === "failed";
            return (
              <li key={step.id} className={`agent-step agent-step--${step.status}`}>
                <span className="agent-step__dot" aria-hidden="true" />
                <button
                  className="agent-step__title"
                  onClick={() => setOpenId(openId === step.id ? null : step.id)}
                  aria-expanded={open}
                  disabled={!step.output}
                >
                  {step.title}
                </button>
                <span className="agent-step__badge">{STEP_LABEL[step.status]}</span>
                {open && step.output ? (
                  <pre className="agent-step__output">{step.output}</pre>
                ) : null}
              </li>
            );
          })}
        </ol>
      ) : null}

      {agent.narrative ? (
        <div className="agent__narrative" aria-label="Agent progress">
          <MarkdownView source={agent.narrative} live />
        </div>
      ) : null}

      {applied.length > 0 ? (
        <div className="agent__files">
          <span className="agent__files-title">Files changed</span>
          {applied.map((change) => (
            <span key={change.path} className="agent__file mono">
              {change.path}
            </span>
          ))}
        </div>
      ) : null}
    </section>
  );
}

/**
 * The undo journal outlives the card: once a run is dismissed, or you move to
 * another chat, this keeps the files it touched one click from restored.
 */
export function AgentUndoBar() {
  const changes = useAgentStore((state) => state.changes);
  const task = useAgentStore((state) => state.task);
  const undoAll = useAgentStore((state) => state.undoAll);
  const applied = changes.filter((change) => change.applied);

  if (task || applied.length === 0) return null;

  return (
    <div className="agent-undo" role="status">
      <Icon name="sparkles" size={12} />
      <span className="agent-undo__text">
        Last run changed {applied.length} file{applied.length === 1 ? "" : "s"}
      </span>
      <span className="spacer" />
      <button
        className="btn btn--sm btn--ghost"
        onClick={() => void undoAll()}
        title="Restore every file the last run changed"
      >
        Undo
      </button>
    </div>
  );
}
