import { Explorer } from "@/components/explorer/Explorer";

/**
 * The sidebar is a single surface: the project file tree. Search and source
 * control live in the bottom panel, so there is no view switcher here.
 */
export function Sidebar() {
  return (
    <aside className="sidebar" aria-label="Project explorer">
      <div className="sidebar__body">
        <Explorer />
      </div>
    </aside>
  );
}
