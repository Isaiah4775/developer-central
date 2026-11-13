import { useEffect } from "react";
import { revealRow } from "@/components/explorer/reveal";
import { Icon } from "@/components/ui/Icon";
import { useAppStore } from "@/state/store";
import type { FileEntry } from "@/types";

interface TreeNodeProps {
  entry: FileEntry;
  depth: number;
  onContextMenu: (entry: FileEntry, event: React.MouseEvent) => void;
}

/** Move focus between the currently visible rows of the tree. */
function moveFocus(row: HTMLElement, key: string): void {
  const container = row.closest<HTMLElement>(".tree");
  if (!container) return;

  const rows = Array.from(container.querySelectorAll<HTMLElement>(".tree-row"));
  const index = rows.indexOf(row);
  if (index === -1) return;

  let next = index;
  if (key === "ArrowDown") next = Math.min(index + 1, rows.length - 1);
  else if (key === "ArrowUp") next = Math.max(index - 1, 0);
  else if (key === "Home") next = 0;
  else if (key === "End") next = rows.length - 1;

  const target = rows[next];
  if (!target) return;
  target.focus();
  // Focus alone can leave the row under the fold when the tree clips its list.
  revealRow(container, target);
}

/** One explorer row. Directories load their children lazily and stay cached. */
export function TreeNode({ entry, depth, onContextMenu }: TreeNodeProps) {
  const expanded = useAppStore((state) => Boolean(state.expanded[entry.path]));
  const children = useAppStore((state) => state.entries[entry.path]);
  const selected = useAppStore((state) => {
    const active = state.tabs.find((tab) => tab.id === state.activeTabId);
    return active?.path === entry.path;
  });
  const dirty = useAppStore((state) =>
    state.tabs.some(
      (tab) => tab.path === entry.path && tab.content !== tab.savedContent,
    ),
  );

  const toggleDirectory = useAppStore((state) => state.toggleDirectory);
  const openFile = useAppStore((state) => state.openFile);
  const refreshTree = useAppStore((state) => state.refreshTree);

  useEffect(() => {
    if (entry.isDir && expanded && !children) {
      void refreshTree(entry.path);
    }
  }, [entry.isDir, entry.path, expanded, children, refreshTree]);

  const handleActivate = () => {
    if (entry.isDir) {
      void toggleDirectory(entry.path);
    } else {
      void openFile(entry.path);
    }
  };

  return (
    <>
      <div
        className={`tree-row ${selected ? "tree-row--selected" : ""}`.trim()}
        style={{ paddingLeft: 4 + depth * 13 }}
        onClick={handleActivate}
        onMouseDown={(event) => {
          // WebKit does not focus a tabindex="-1" row on click, and the tree's
          // keyboard handling depends on the row holding focus.
          event.currentTarget.focus();
        }}
        onContextMenu={(event) => {
          event.preventDefault();
          onContextMenu(entry, event);
        }}
        role="treeitem"
        aria-expanded={entry.isDir ? expanded : undefined}
        aria-selected={selected}
        tabIndex={selected ? 0 : -1}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            handleActivate();
          }
          if (event.key === "ArrowRight" && entry.isDir && !expanded) {
            event.preventDefault();
            void toggleDirectory(entry.path);
          }
          if (event.key === "ArrowLeft" && entry.isDir && expanded) {
            event.preventDefault();
            void toggleDirectory(entry.path);
          }
          if (
            event.key === "ArrowDown" ||
            event.key === "ArrowUp" ||
            event.key === "Home" ||
            event.key === "End"
          ) {
            event.preventDefault();
            moveFocus(event.currentTarget, event.key);
          }
        }}
      >
        <span
          className={`tree-row__chevron ${expanded ? "tree-row__chevron--open" : ""}`.trim()}
        >
          {entry.isDir ? <Icon name="chevron-right" size={12} /> : null}
        </span>
        <span
          className={`tree-row__icon ${entry.isDir ? "tree-row__icon--folder" : ""}`.trim()}
        >
          <Icon
            name={entry.isDir ? (expanded ? "folder-open" : "folder") : "file"}
            size={14}
          />
        </span>
        <span className="tree-row__name">{entry.name}</span>
        {dirty ? <span className="tree-row__dirty" aria-label="Unsaved changes" /> : null}
      </div>

      {entry.isDir && expanded
        ? (children ?? []).map((child) => (
            <TreeNode
              key={child.path}
              entry={child}
              depth={depth + 1}
              onContextMenu={onContextMenu}
            />
          ))
        : null}
    </>
  );
}
