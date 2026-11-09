import { Icon } from "@/components/ui/Icon";
import { useAppStore } from "@/state/store";

/**
 * Problems stay honest: Stage 1 has no language service, so there is nothing to
 * report and the panel says exactly that instead of inventing diagnostics.
 */
export function ProblemsPanel() {
  const tabs = useAppStore((state) => state.tabs);
  const unsaved = tabs.filter((tab) => tab.content !== tab.savedContent);

  return (
    <div className="output-list">
      <div className="empty-state">
        <span className="empty-state__icon">
          <Icon name="check" size={22} />
        </span>
        <span className="empty-state__title">No problems detected</span>
        <span>
          Static diagnostics arrive with the language service in a later stage.
          {unsaved.length > 0
            ? ` ${unsaved.length} file(s) currently have unsaved changes.`
            : ""}
        </span>
      </div>
    </div>
  );
}
