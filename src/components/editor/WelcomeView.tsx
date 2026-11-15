import { Icon } from "@/components/ui/Icon";
import { formatShortcut } from "@/lib/keys";
import { promptDialog } from "@/state/dialogs";
import { useAppStore } from "@/state/store";

const SHORTCUTS: { label: string; spec: string }[] = [
  { label: "Command palette", spec: "Mod+K" },
  { label: "Go to file", spec: "Mod+P" },
  { label: "Save file", spec: "Mod+S" },
  { label: "New file", spec: "Mod+N" },
  { label: "Close editor", spec: "Mod+W" },
  { label: "Toggle terminal", spec: "Mod+`" },
  { label: "Toggle sidebar", spec: "Mod+B" },
  { label: "Settings", spec: "Mod+," },
];

/** Shown whenever no editor tab is open: launch actions, recents and shortcuts. */
export function WelcomeView() {
  const project = useAppStore((state) => state.project);
  const runtime = useAppStore((state) => state.runtime);
  const recentProjects = useAppStore((state) => state.settings.recentProjects);
  const openProject = useAppStore((state) => state.openProject);
  const openPalette = useAppStore((state) => state.openPalette);
  const createFile = useAppStore((state) => state.createFile);

  const startNewFile = async () => {
    const name = await promptDialog({
      title: "New file",
      message: "Inside the project root",
      label: "File name",
      initial: "untitled.md",
      confirmLabel: "Create",
    });
    if (!name) return;
    await createFile(null, name);
  };

  return (
    <div className="welcome">
      <div className="welcome__inner">
        <span className="welcome__badge">Local-first workspace</span>
        <div>
          <h1 className="welcome__title">
            {project ? project.name : "Your workspace, ready to build."}
          </h1>
          <p className="welcome__subtitle" style={{ marginTop: 10 }}>
            {project
              ? "Pick a file from the explorer to start editing. Tabs, unsaved state and undo history are kept per file."
              : "Open a local project to browse real files, edit them with a full code editor, and run safe read-only commands in the integrated terminal."}
          </p>
        </div>

        {runtime === "browser" ? (
          <div className="banner">
            <span className="banner__icon">
              <Icon name="alert" size={15} />
            </span>
            <span>
              This window is a browser preview, so the Rust backend is not attached.
              Run <code className="mono">npm run tauri dev</code> to use real project
              folders, the filesystem and the terminal.
            </span>
          </div>
        ) : null}

        <div className="welcome__actions">
          <button className="btn" onClick={() => void openProject()}>
            <Icon name="folder-open" size={15} />
            {project ? "Open another project" : "Open project"}
          </button>
          {project ? (
            <button className="btn" onClick={() => void startNewFile()}>
              <Icon name="file-plus" size={15} />
              New file
            </button>
          ) : null}
          <button className="btn" onClick={() => openPalette("commands")}>
            <Icon name="terminal" size={15} />
            Command palette
            <kbd>{formatShortcut("Mod+K")}</kbd>
          </button>
        </div>

        {!project && recentProjects.length > 0 ? (
          <div className="welcome__section">
            <span className="welcome__section-title">Recent projects</span>
            <ul className="recent-list">
              {recentProjects.map((path) => {
                const name = path.split("/").pop() ?? path;
                return (
                  <li key={path}>
                    <button
                      className="recent-item"
                      onClick={() => void openProject(path)}
                      title={path}
                    >
                      <Icon name="folder" size={16} />
                      <span className="recent-item__main">
                        <span className="recent-item__name">{name}</span>
                        <span className="recent-item__path">{path}</span>
                      </span>
                      <Icon name="chevron-right" size={14} />
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}

        <div className="welcome__section">
          <span className="welcome__section-title">Keyboard</span>
          <div className="shortcut-grid">
            {SHORTCUTS.map((shortcut) => (
              <div className="shortcut-card" key={shortcut.spec}>
                <span>{shortcut.label}</span>
                <kbd>{formatShortcut(shortcut.spec)}</kbd>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
