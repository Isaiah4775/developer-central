import { useEffect, useState } from "react";
import { TreeNode } from "@/components/explorer/TreeNode";
import { revealRow } from "@/components/explorer/reveal";
import { Icon } from "@/components/ui/Icon";
import { promptDialog } from "@/state/dialogs";
import { useAppStore } from "@/state/store";
import type { FileEntry } from "@/types";

interface MenuState {
  entry: FileEntry;
  x: number;
  y: number;
}

/** Project explorer: real directory listing, lazy expansion, full write actions. */
export function Explorer() {
  const project = useAppStore((state) => state.project);
  const rootEntries = useAppStore((state) => state.entries[""]);
  const recentProjects = useAppStore((state) => state.settings.recentProjects);

  const openProject = useAppStore((state) => state.openProject);
  const refreshTree = useAppStore((state) => state.refreshTree);
  const createFile = useAppStore((state) => state.createFile);
  const createDirectory = useAppStore((state) => state.createDirectory);
  const renamePath = useAppStore((state) => state.renamePath);
  const deletePath = useAppStore((state) => state.deletePath);
  const toast = useAppStore((state) => state.toast);

  const [menu, setMenu] = useState<MenuState | null>(null);

  useEffect(() => {
    if (project && !rootEntries) void refreshTree("");
  }, [project, rootEntries, refreshTree]);

  useEffect(() => {
    if (!menu) return;
    const dismiss = () => setMenu(null);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenu(null);
    };
    window.addEventListener("mousedown", dismiss);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", dismiss);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [menu]);

  const newFileIn = async (directory: string) => {
    setMenu(null);
    const name = await promptDialog({
      title: "New file",
      message: directory ? `Inside ${directory}/` : "Inside the project root",
      label: "File name",
      initial: "untitled.md",
      confirmLabel: "Create",
    });
    if (!name) return;
    await createFile(directory || null, name);
  };

  const newFolderIn = async (directory: string) => {
    setMenu(null);
    const name = await promptDialog({
      title: "New folder",
      message: directory ? `Inside ${directory}/` : "Inside the project root",
      label: "Folder name",
      initial: "new-folder",
      confirmLabel: "Create",
    });
    if (!name) return;
    await createDirectory(directory || null, name);
  };

  if (!project) {
    return (
      <div className="explorer explorer--welcome">
        <div className="empty-state">
          <span className="empty-state__icon">
            <Icon name="folder-open" size={26} />
          </span>
          <span className="empty-state__title">No project open</span>
          <span>Open a local folder to browse and edit its real files.</span>
          <button className="btn btn--sm" onClick={() => void openProject()}>
            <Icon name="folder-open" size={14} />
            Open project
          </button>
        </div>
        {recentProjects.length > 0 ? (
          <div style={{ padding: "0 10px 14px" }}>
            <div className="welcome__section-title" style={{ padding: "0 2px 6px" }}>
              Recent
            </div>
            {recentProjects.slice(0, 4).map((path) => (
              <button
                key={path}
                className="search-result"
                title={path}
                onClick={() => void openProject(path)}
              >
                <Icon name="folder" size={14} />
                <span className="search-result__main">
                  <span className="search-result__name">{path.split("/").pop() ?? path}</span>
                  <span className="search-result__dir">{path}</span>
                </span>
              </button>
            ))}
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div className="explorer">
      <div className="panel-heading">
        <span className="panel-heading__title" title={project.path}>
          {project.name}
        </span>
        <div className="panel-heading__actions">
          <button
            className="icon-button"
            title="New file"
            aria-label="New file"
            onClick={() => void newFileIn("")}
          >
            <Icon name="file-plus" size={14} />
          </button>
          <button
            className="icon-button"
            title="New folder"
            aria-label="New folder"
            onClick={() => void newFolderIn("")}
          >
            <Icon name="folder-plus" size={14} />
          </button>
          <button
            className="icon-button"
            title="Refresh"
            aria-label="Refresh explorer"
            onClick={() => void refreshTree("")}
          >
            <Icon name="refresh" size={14} />
          </button>
        </div>
      </div>

      <div
        className="tree"
        role="tree"
        aria-label="Project files"
        tabIndex={0}
        onKeyDown={(event) => {
          const tree = event.currentTarget;
          if (event.key === "PageDown" || event.key === "PageUp") {
            event.preventDefault();
            const rows = Array.from(tree.querySelectorAll<HTMLElement>(".tree-row"));
            const current = document.activeElement;
            const index = current instanceof HTMLElement ? rows.indexOf(current) : -1;
            if (index === -1) {
              // No row focused yet: scroll the list without claiming selection.
              const step = Math.round(tree.clientHeight * 0.9);
              tree.scrollBy({ top: event.key === "PageDown" ? step : -step });
              return;
            }
            // Move the focus by a page so the ring never scrolls out of sight.
            const rowHeight = rows[0]?.getBoundingClientRect().height || 24;
            const perPage = Math.max(1, Math.floor(tree.clientHeight / rowHeight) - 1);
            const delta = event.key === "PageDown" ? perPage : -perPage;
            const next = rows[Math.min(rows.length - 1, Math.max(0, index + delta))];
            if (!next) return;
            next.focus();
            revealRow(tree, next);
            return;
          }
          if (event.target !== tree) return;
          if (event.key !== "ArrowDown" && event.key !== "Home" && event.key !== "End") return;
          event.preventDefault();
          const rows = tree.querySelectorAll<HTMLElement>(".tree-row");
          const row = event.key === "End" ? rows[rows.length - 1] : rows[0];
          if (!row) return;
          row.focus();
          revealRow(tree, row);
        }}
      >
        {rootEntries && rootEntries.length === 0 ? (
          <div className="empty-state">
            <span>This folder is empty.</span>
            <button className="btn btn--sm" onClick={() => void newFileIn("")}>
              <Icon name="file-plus" size={14} />
              Create a file
            </button>
          </div>
        ) : null}
        {(rootEntries ?? []).map((entry) => (
          <TreeNode
            key={entry.path}
            entry={entry}
            depth={0}
            onContextMenu={(target, event) =>
              setMenu({ entry: target, x: event.clientX, y: event.clientY })
            }
          />
        ))}
      </div>

      {menu ? (
        <div
          className="context-menu"
          style={{
            left: Math.min(menu.x, window.innerWidth - 200),
            top: Math.min(menu.y, window.innerHeight - 220),
          }}
          onMouseDown={(event) => event.stopPropagation()}
        >
          {menu.entry.isDir ? (
            <>
              <button
                className="context-menu__item"
                onClick={() => void newFileIn(menu.entry.path)}
              >
                <Icon name="file-plus" size={14} />
                New file
              </button>
              <button
                className="context-menu__item"
                onClick={() => void newFolderIn(menu.entry.path)}
              >
                <Icon name="folder-plus" size={14} />
                New folder
              </button>
              <div className="context-menu__sep" />
            </>
          ) : null}
          <button
            className="context-menu__item"
            onClick={() => {
              const path = menu.entry.path;
              setMenu(null);
              void renamePath(path);
            }}
          >
            <Icon name="edit" size={14} />
            Rename
          </button>
          <button
            className="context-menu__item"
            onClick={() => {
              const path = menu.entry.path;
              setMenu(null);
              void navigator.clipboard
                .writeText(path)
                .then(() => toast("success", "Relative path copied"))
                .catch(() => toast("error", "Clipboard is unavailable"));
            }}
          >
            <Icon name="file" size={14} />
            Copy relative path
          </button>
          <div className="context-menu__sep" />
          <button
            className="context-menu__item context-menu__item--danger"
            onClick={() => {
              const path = menu.entry.path;
              setMenu(null);
              void deletePath(path);
            }}
          >
            <Icon name="trash" size={14} />
            Delete
          </button>
        </div>
      ) : null}
    </div>
  );
}
