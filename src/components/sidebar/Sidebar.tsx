import { Explorer } from "@/components/explorer/Explorer";
import { OutlinePanel } from "@/components/explorer/OutlinePanel";
import { useAppStore } from "@/state/store";

/**
 * The sidebar hosts the project tree and the active file's outline. Search and
 * source control stay in the bottom panel; the outline is editor-local, so it
 * belongs next to the tree.
 */
export function Sidebar() {
  const showOutline = useAppStore((state) => state.settings.editor.showOutline);
  const sidebarView = useAppStore((state) => state.sidebarView);
  const setSidebarView = useAppStore((state) => state.setSidebarView);
  const active = showOutline ? sidebarView : "explorer";

  return (
    <aside className="sidebar" aria-label="Project explorer">
      {showOutline ? (
        <div className="sidebar__switch" role="tablist" aria-label="Sidebar views">
          <button
            role="tab"
            aria-selected={active === "explorer"}
            className={`sidebar__switch-item ${active === "explorer" ? "sidebar__switch-item--active" : ""}`.trim()}
            onClick={() => setSidebarView("explorer")}
          >
            Explorer
          </button>
          <button
            role="tab"
            aria-selected={active === "outline"}
            className={`sidebar__switch-item ${active === "outline" ? "sidebar__switch-item--active" : ""}`.trim()}
            onClick={() => setSidebarView("outline")}
          >
            Outline
          </button>
        </div>
      ) : null}
      <div className="sidebar__body">
        {active === "outline" ? <OutlinePanel /> : <Explorer />}
      </div>
    </aside>
  );
}
