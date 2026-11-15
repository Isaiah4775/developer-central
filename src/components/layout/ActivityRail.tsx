import { Icon } from "@/components/ui/Icon";
import { isMac } from "@/lib/keys";
import { useAppStore } from "@/state/store";

const mod = isMac ? "⌘" : "Ctrl+";

/**
 * The workspace rail. The explorer and every surface that can share the window
 * live here instead of the title bar, so the header keeps the project identity
 * and the controls sit next to what they open.
 */
export function ActivityRail() {
  const sidebarVisible = useAppStore((state) => state.sidebarVisible);
  const toggleSidebar = useAppStore((state) => state.toggleSidebar);
  const aiVisible = useAppStore((state) => state.aiVisible);
  const chatFullscreen = useAppStore((state) => state.chatFullscreen);
  const panelVisible = useAppStore((state) => state.panelVisible);
  const toggleAi = useAppStore((state) => state.toggleAi);
  const setAiOpen = useAppStore((state) => state.setAiOpen);
  const togglePanel = useAppStore((state) => state.togglePanel);
  const showPanel = useAppStore((state) => state.showPanel);
  const setSettingsOpen = useAppStore((state) => state.setSettingsOpen);
  const openPalette = useAppStore((state) => state.openPalette);

  return (
    <nav className="rail" aria-label="Primary">
      <button
        className={`rail__item ${sidebarVisible ? "rail__item--active" : ""}`.trim()}
        onClick={toggleSidebar}
        aria-pressed={sidebarVisible}
        aria-label="Toggle project explorer"
        title={`Project explorer (${mod}B)`}
      >
        <Icon name="panel-left" size={17} />
      </button>
      <button
        className="rail__item"
        onClick={() => openPalette("files")}
        aria-label="Search files"
        title={`Search files (${mod}P)`}
      >
        <Icon name="search" size={17} />
      </button>
      <button
        className={`rail__item ${aiVisible ? "rail__item--active" : ""}`.trim()}
        onClick={() => (chatFullscreen ? setAiOpen(true) : toggleAi())}
        aria-pressed={aiVisible}
        aria-label="AI workspace"
        title={`AI workspace (${mod}⇧A)`}
      >
        <Icon name="sparkles" size={17} />
      </button>
      <button
        className={`rail__item ${panelVisible ? "rail__item--active" : ""}`.trim()}
        onClick={() => (chatFullscreen ? showPanel("terminal") : togglePanel())}
        aria-pressed={panelVisible}
        aria-label="Terminal"
        title={`Terminal (${mod}\`)`}
      >
        <Icon name="terminal" size={17} />
      </button>
      <button
        className="rail__item"
        onClick={() => openPalette("commands")}
        aria-label="Command palette"
        title={`Command palette (${mod}K)`}
      >
        <Icon name="command" size={17} />
      </button>

      <span className="rail__spacer" />

      <button
        className="rail__item"
        onClick={() => setSettingsOpen(true)}
        aria-label="Settings"
        title={`Settings (${mod},)`}
      >
        <Icon name="settings" size={17} />
      </button>
    </nav>
  );
}
