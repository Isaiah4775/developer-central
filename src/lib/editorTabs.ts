import type { EditorTab } from "@/types";

export interface OpenedTabResult {
  tabs: EditorTab[];
  activeTabId: string;
  replacedId: string | null;
}

export function applyOpenedTab(
  tabs: EditorTab[],
  activeTabId: string | null,
  incoming: EditorTab,
): OpenedTabResult {
  const existing = tabs.find((tab) => tab.path === incoming.path);
  if (existing) {
    return { tabs, activeTabId: existing.id, replacedId: null };
  }

  const activeIndex = tabs.findIndex((tab) => tab.id === activeTabId);
  if (activeIndex >= 0) {
    const active = tabs[activeIndex];
    if (active.content === active.savedContent) {
      const next = [...tabs];
      next.splice(activeIndex, 1, incoming);
      return {
        tabs: next,
        activeTabId: incoming.id,
        replacedId: active.id,
      };
    }
  }

  return {
    tabs: [...tabs, incoming],
    activeTabId: incoming.id,
    replacedId: null,
  };
}
