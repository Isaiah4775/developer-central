import { useEffect } from "react";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { exitApp, isDesktop } from "@/services/backend";
import { confirmDialog } from "@/state/dialogs";
import { useAppStore } from "@/state/store";

/**
 * Desktop lifecycle wiring:
 * - the window's close button and the menu's Quit both pass through the
 *   unsaved-changes guard before the process exits;
 * - the native Settings menu item opens the in-app dialog.
 */
export function useAppLifecycle(): void {
  useEffect(() => {
    if (!isDesktop) return;

    const cleanups: UnlistenFn[] = [];
    let cancelled = false;

    const requestQuit = async (): Promise<void> => {
      const state = useAppStore.getState();
      const dirty = state.tabs.filter((tab) => tab.content !== tab.savedContent);

      if (dirty.length > 0 && state.settings.confirmDestructive) {
        const ok = await confirmDialog({
          title: "Quit with unsaved changes?",
          message: `${dirty.length} file(s) have unsaved changes that will be lost. Save with ⌘⌥S first, or quit anyway.`,
          confirmLabel: "Quit without saving",
          cancelLabel: "Keep editing",
          danger: true,
        });
        if (!ok) return;
      }

      try {
        await exitApp();
      } catch (error) {
        state.toast("error", `Could not quit cleanly: ${String(error)}`);
        state.pushOutput("error", `Quit failed: ${String(error)}`);
      }
    };

    const register = async (): Promise<void> => {
      try {
        const appWindow = getCurrentWindow();
        const unClose = await appWindow.onCloseRequested(async (event) => {
          event.preventDefault();
          await requestQuit();
        });
        if (cancelled) unClose();
        else cleanups.push(unClose);

        const unSettings = await listen("app://open-settings", () => {
          useAppStore.getState().setSettingsOpen(true);
        });
        if (cancelled) unSettings();
        else cleanups.push(unSettings);

        const unQuit = await listen("app://quit-requested", () => {
          void requestQuit();
        });
        if (cancelled) unQuit();
        else cleanups.push(unQuit);
      } catch (error) {
        useAppStore
          .getState()
          .pushOutput("warn", `Desktop lifecycle hooks unavailable: ${String(error)}`);
      }
    };

    void register();

    return () => {
      cancelled = true;
      cleanups.forEach((dispose) => dispose());
    };
  }, []);
}
