import { useEffect, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { diffHunks, diffLines, diffStats, type DiffLine } from "@/lib/diff";
import type { EditProposal } from "@/lib/ai/edits";
import { applyEdit } from "@/services/edits";
import { errorMessage, isDesktop, readTextFile } from "@/services/backend";
import { useAppStore } from "@/state/store";

type Status = "idle" | "applying" | "applied";

function Line({ line }: { line: DiffLine }) {
  const marker = line.kind === "add" ? "+" : line.kind === "remove" ? "−" : " ";
  return (
    <div className={`edit-diff__line edit-diff__line--${line.kind}`}>
      <span className="edit-diff__no">{line.oldLine ?? ""}</span>
      <span className="edit-diff__no">{line.newLine ?? ""}</span>
      <span className="edit-diff__marker">{marker}</span>
      <span className="edit-diff__text">{line.text || " "}</span>
    </div>
  );
}

/**
 * One proposed file edit. Nothing touches disk until Apply, and the diff is
 * computed against the file as it currently exists so a stale proposal is
 * visible before it is accepted.
 */
export function EditProposalCard({ proposal }: { proposal: EditProposal }) {
  const hasProject = useAppStore((state) => state.project !== null);
  const openTab = useAppStore(
    (state) => state.tabs.find((tab) => tab.path === proposal.path) ?? null,
  );
  const toast = useAppStore((state) => state.toast);

  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState<string | null>(null);
  const [showDiff, setShowDiff] = useState(false);
  const [base, setBase] = useState<string | null>(null);
  const [baseKnown, setBaseKnown] = useState(false);

  const canApply = isDesktop && hasProject && status === "idle";

  // Load the on-disk version lazily: the open buffer is authoritative when it exists.
  useEffect(() => {
    if (!showDiff || baseKnown) return;
    if (openTab) {
      setBase(openTab.savedContent);
      setBaseKnown(true);
      return;
    }
    let cancelled = false;
    void readTextFile(proposal.path)
      .then((file) => {
        if (!cancelled) setBase(file.content);
      })
      .catch(() => {
        if (!cancelled) setBase("");
      })
      .finally(() => {
        if (!cancelled) setBaseKnown(true);
      });
    return () => {
      cancelled = true;
    };
  }, [showDiff, baseKnown, openTab, proposal.path]);

  const lines = base === null ? null : diffLines(base, proposal.content);
  const stats = lines ? diffStats(lines) : null;
  const lineCount = proposal.content.split("\n").length;

  const apply = async (): Promise<void> => {
    setStatus("applying");
    setError(null);
    try {
      const applied = await applyEdit(proposal);
      setStatus("applied");
      toast(
        "success",
        `${applied.created ? "Created" : "Updated"} ${applied.path} (${applied.lines} lines)`,
      );
    } catch (failure) {
      setStatus("idle");
      setError(errorMessage(failure));
    }
  };

  return (
    <article className={`edit-card ${status === "applied" ? "edit-card--done" : ""}`.trim()}>
      <header className="edit-card__head">
        <Icon name={status === "applied" ? "check" : "file-code"} size={13} />
        <span className="edit-card__path mono truncate" title={proposal.path}>
          {proposal.path}
        </span>
        <span className="edit-card__stats">
          {stats ? `+${stats.added} −${stats.removed}` : `${lineCount} lines`}
        </span>
      </header>

      <div className="edit-card__actions">
        <button
          className="btn btn--sm btn--ghost"
          onClick={() => setShowDiff((open) => !open)}
          aria-expanded={showDiff}
        >
          {showDiff ? "Hide diff" : "Review diff"}
        </button>
        <button
          className="btn btn--sm btn--ghost"
          onClick={() => {
            void navigator.clipboard
              .writeText(proposal.content)
              .then(() => toast("success", "Edit copied"))
              .catch(() => toast("error", "Could not copy the edit"));
          }}
        >
          Copy
        </button>
        <button
          className="btn btn--sm btn--primary"
          onClick={() => void apply()}
          disabled={!canApply}
          title={
            !isDesktop
              ? "Applying edits needs the desktop app"
              : !hasProject
                ? "Open a project folder first"
                : undefined
          }
        >
          {status === "applied" ? "Applied" : status === "applying" ? "Applying…" : "Apply"}
        </button>
      </div>

      {showDiff ? (
        lines && stats ? (
          stats.added === 0 && stats.removed === 0 ? (
            <p className="edit-card__note">This file already matches the proposal.</p>
          ) : (
            <div className="edit-diff" role="group" aria-label={`Diff for ${proposal.path}`}>
              {diffHunks(lines).map((hunk, index) => (
                <div className="edit-diff__hunk" key={index}>
                  <div className="edit-diff__range">
                    @@ -{hunk.oldStart} +{hunk.newStart} @@
                  </div>
                  {hunk.lines.map((line, lineIndex) => (
                    <Line key={lineIndex} line={line} />
                  ))}
                </div>
              ))}
            </div>
          )
        ) : (
          <p className="edit-card__note">Reading the current file…</p>
        )
      ) : null}

      {error ? (
        <p className="edit-card__error" role="alert">
          {error}
        </p>
      ) : null}
    </article>
  );
}
