import { Icon } from "@/components/ui/Icon";
import { languageLabel } from "@/lib/languages";
import { useAppStore } from "@/state/store";

/** Git · branch · save state · cursor · language · runtime · readiness. */
export function StatusBar() {
  const project = useAppStore((state) => state.project);
  const git = useAppStore((state) => state.git);
  const busy = useAppStore((state) => state.busy);
  const info = useAppStore((state) => state.info);
  const runtime = useAppStore((state) => state.runtime);
  const tabs = useAppStore((state) => state.tabs);
  const activeTabId = useAppStore((state) => state.activeTabId);

  const activeTab = tabs.find((tab) => tab.id === activeTabId) ?? null;
  const dirtyCount = tabs.filter((tab) => tab.content !== tab.savedContent).length;

  const branchLabel = !project
    ? "No project"
    : git?.isRepo
      ? (git.branch ?? "Detached HEAD")
      : "No repository";

  return (
    <footer className="status-bar">
      <div className="status-bar__group">
        <span className="status-item" title="Source control">
          <Icon name="git" size={11} />
          {branchLabel}
        </span>
        {git?.isRepo && git.head ? (
          <span className="status-item mono">{git.head}</span>
        ) : null}
        {project ? (
          <span className="status-item" title="Unsaved files">
            <span
              className={`status-item__dot ${dirtyCount > 0 ? "status-item__dot--dirty" : ""}`.trim()}
            />
            {dirtyCount > 0 ? `${dirtyCount} unsaved` : "Saved"}
          </span>
        ) : null}
      </div>

      <div className="status-bar__group">
        {activeTab ? (
          <span className="status-item">
            Ln {activeTab.cursorLine}, Col {activeTab.cursorColumn}
          </span>
        ) : null}
        {activeTab ? (
          <span className="status-item">{languageLabel(activeTab.language)}</span>
        ) : null}
        <span className="status-item">
          {runtime === "desktop"
            ? `${info?.os ?? "desktop"}/${info?.arch ?? "native"}`
            : "Browser preview"}
        </span>
        <span className="status-item status-item--accent">{busy ?? "Ready"}</span>
      </div>
    </footer>
  );
}
