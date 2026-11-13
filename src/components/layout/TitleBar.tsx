import { Icon } from "@/components/ui/Icon";
import { isMac } from "@/lib/keys";
import { useAppStore } from "@/state/store";

/** Top navigation: search, the AI workspace, the terminal panel and settings. */
export function TitleBar() {
  const project = useAppStore((state) => state.project);
  const git = useAppStore((state) => state.git);
  const panelVisible = useAppStore((state) => state.panelVisible);
  const aiVisible = useAppStore((state) => state.aiVisible);
  const chatFullscreen = useAppStore((state) => state.chatFullscreen);
  const toggleAi = useAppStore((state) => state.toggleAi);
  const setAiOpen = useAppStore((state) => state.setAiOpen);
  const showPanel = useAppStore((state) => state.showPanel);
  const theme = useAppStore((state) => state.settings.theme);

  const togglePanel = useAppStore((state) => state.togglePanel);
  const setSettingsOpen = useAppStore((state) => state.setSettingsOpen);
  const openPalette = useAppStore((state) => state.openPalette);
  const updateSettings = useAppStore((state) => state.updateSettings);

  return (
    <header className={`titlebar ${isMac ? "titlebar--mac" : ""}`.trim()}>
      {/* Drag layer sits behind the content so header buttons stay clickable:
          a drag region on the header itself swallows every click on its children. */}
      <div className="titlebar__drag" data-tauri-drag-region aria-hidden="true" />
      <div className="titlebar__brand drag-area">
        <span className="logo" aria-hidden="true">
          ◆
        </span>
        <span className="titlebar__appname">Dev Command Center</span>
        {project ? (
          <span className="titlebar__project" title={project.path}>
            {project.name}
          </span>
        ) : null}
        {git?.isRepo && git.branch ? (
          <span className="chip chip--accent" title={`On branch ${git.branch}`}>
            <Icon name="git" size={12} />
            {git.branch}
          </span>
        ) : null}
      </div>

      <nav className="titlebar__nav" aria-label="Primary">
        <button className="nav-item" onClick={() => openPalette("files")}>
          <Icon name="search" size={14} />
          Search
        </button>
        <button
          className={`nav-item ${aiVisible ? "nav-item--active" : ""}`.trim()}
          onClick={() => (chatFullscreen ? setAiOpen(true) : toggleAi())}
          aria-pressed={aiVisible}
          title={`AI workspace (${isMac ? "⌘⇧A" : "Ctrl+Shift+A"})`}
        >
          <Icon name="sparkles" size={14} />
          AI
        </button>
        <button
          className={`nav-item ${panelVisible ? "nav-item--active" : ""}`.trim()}
          onClick={() => (chatFullscreen ? showPanel("terminal") : togglePanel())}
        >
          <Icon name="terminal" size={14} />
          Terminal
        </button>
        <button className="nav-item" onClick={() => setSettingsOpen(true)}>
          <Icon name="settings" size={14} />
          Settings
        </button>
      </nav>

      <div className="titlebar__actions">
        <button
          className="icon-button"
          onClick={() =>
            updateSettings((current) => ({
              ...current,
              theme: theme === "dark" ? "light" : "dark",
            }))
          }
          title={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
          aria-label="Toggle theme"
        >
          <Icon name={theme === "dark" ? "sun" : "moon"} size={15} />
        </button>
        <button
          className="icon-button"
          onClick={() => openPalette("commands")}
          title={`Command palette (${isMac ? "⌘K" : "Ctrl+K"})`}
          aria-label="Open command palette"
        >
          <Icon name="terminal" size={15} />
        </button>
      </div>
    </header>
  );
}
