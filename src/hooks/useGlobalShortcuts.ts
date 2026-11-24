import { useEffect } from "react";
import { SHORTCUTS, getCommand } from "@/commands/registry";
import { isFunctionKeySpec, isTypingTarget, matchesEvent } from "@/lib/keys";
import { useAppStore } from "@/state/store";

/**
 * One window-level key listener for every accelerator. CodeMirror runs on the
 * editor element and handles its own keys first, so anything it consumed arrives
 * here already marked as defaultPrevented.
 */
export function useGlobalShortcuts(): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;

      for (const binding of SHORTCUTS) {
        if (!matchesEvent(event, binding.spec)) continue;

        const command = getCommand(binding.commandId);
        if (!command) continue;

        // Plain-key shortcuts must not hijack typing in inputs — but the editor
        // is a contenteditable, so function keys still have to reach F2/F12.
        const plainKey = !binding.spec.includes("Mod+");
        if (isTypingTarget(event.target) && plainKey && !isFunctionKeySpec(binding.spec)) {
          continue;
        }

        const state = useAppStore.getState();
        if (command.when && !command.when(state)) continue;

        event.preventDefault();
        void command.run();
        return;
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}
