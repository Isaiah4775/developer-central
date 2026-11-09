import { useEffect } from "react";
import { saveSession } from "@/lib/session";
import { useAppStore } from "@/state/store";

/** Persist the open project and tabs so the next launch reopens where you left off. */
export function useSessionPersistence(): void {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;

    const unsubscribe = useAppStore.subscribe((state, previous) => {
      const changed =
        state.project?.path !== previous.project?.path ||
        state.tabs !== previous.tabs ||
        state.activeTabId !== previous.activeTabId;
      if (!changed) return;

      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        const current = useAppStore.getState();
        if (!current.project) return;
        const active = current.tabs.find((tab) => tab.id === current.activeTabId);
        saveSession({
          projectPath: current.project.path,
          openPaths: current.tabs.map((tab) => tab.path),
          activePath: active?.path ?? null,
        });
      }, 400);
    });

    return () => {
      if (timer) clearTimeout(timer);
      unsubscribe();
    };
  }, []);
}
