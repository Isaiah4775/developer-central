/**
 * Writing AI-proposed edits.
 *
 * This is the only place an assistant reply reaches the filesystem. It re-reads
 * the file first so the write is refused if something changed on disk, and it
 * updates an open tab in place instead of silently reloading it.
 */
import { confirmDialog } from "@/state/dialogs";
import { useAppStore } from "@/state/store";
import { isDesktop, errorMessage, readTextFile, writeTextFile } from "@/services/backend";

export interface AppliedEdit {
  path: string;
  created: boolean;
  lines: number;
}

export async function applyEdit(
  proposal: {
    path: string;
    content: string;
  },
  options: { openAfterApply?: boolean } = {},
): Promise<AppliedEdit> {
  if (!isDesktop) {
    throw new Error("Applying edits needs the desktop app — this browser tab has no filesystem.");
  }
  if (!useAppStore.getState().project) {
    throw new Error("Open a project folder before applying an AI edit.");
  }

  let modified: number | null = null;
  let created = true;
  try {
    const file = await readTextFile(proposal.path);
    modified = file.modified;
    created = false;
  } catch {
    // The file does not exist yet: writing it creates it, which the backend
    // allows as long as the parent folder is inside the project.
  }

  let outcome = await writeTextFile(proposal.path, proposal.content, modified);
  if (outcome.status === "conflict") {
    const overwrite = await confirmDialog({
      title: "File changed on disk",
      message: `${proposal.path} was modified outside the app since the assistant read it. Overwrite it with the AI version?`,
      confirmLabel: "Overwrite",
      danger: true,
    });
    if (!overwrite) throw new Error("Edit not applied — the file has newer changes on disk.");
    outcome = await writeTextFile(proposal.path, proposal.content, null);
  }
  if (outcome.status !== "written") {
    throw new Error("The edit was not written.");
  }

  const written = outcome;
  const store = useAppStore.getState();
  const openTab = store.tabs.find(
    (tab) => tab.path === written.entry.path || tab.path === proposal.path,
  );

  if (openTab) {
    // The buffer now matches disk, so drop the dirty flag and force the editor
    // to rebuild from the new text without changing the current view.
    useAppStore.setState((state) => ({
      tabs: state.tabs.map((tab) =>
        tab.id === openTab.id
          ? {
              ...tab,
              path: written.entry.path,
              title: written.entry.name,
              content: proposal.content,
              savedContent: proposal.content,
              modified: written.modified,
              reloadToken: tab.reloadToken + 1,
            }
          : tab,
      ),
    }));
  } else if (options.openAfterApply !== false) {
    try {
      await useAppStore.getState().openFile(written.entry.path);
    } catch (error) {
      useAppStore.getState().toast("error", errorMessage(error));
    }
  }

  const parent = written.entry.path.includes("/")
    ? written.entry.path.slice(0, written.entry.path.lastIndexOf("/"))
    : "";
  void useAppStore.getState().refreshTree(parent);
  useAppStore.getState().pushOutput("info", `AI edit applied to ${written.entry.path}`);

  return {
    path: written.entry.path,
    created,
    lines: proposal.content.split("\n").length,
  };
}
