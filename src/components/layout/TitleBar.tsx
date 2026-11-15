import { Icon } from "@/components/ui/Icon";
import { isMac } from "@/lib/keys";
import { useAppStore } from "@/state/store";

/** Project identity and the window-wide theme switch; the rail holds navigation. */
export function TitleBar() {
  const project = useAppStore((state) => state.project);
  const git = useAppStore((state) => state.git);
  const theme = useAppStore((state) => state.settings.theme);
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
      </div>
    </header>
  );
}
