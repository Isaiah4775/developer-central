import { create } from "zustand";
import { getActiveEditorView } from "@/editor/bridge";
import * as backend from "@/services/backend";
import { isDesktop } from "@/services/backend";
import type { AppCommand } from "@/commands/registry";
import { useAppStore } from "@/state/store";
import type { PluginInfo, PluginList } from "@/types";

interface PluginState {
  dir: string;
  plugins: PluginInfo[];
  /** Commands contributed by enabled plugins, in palette order. */
  commands: AppCommand[];
  loaded: boolean;
  load: () => Promise<void>;
  setEnabled: (id: string, enabled: boolean) => Promise<void>;
}

function insertText(text: string): void {
  const view = getActiveEditorView();
  if (!view) {
    return;
  }
  view.focus();
  const { from, to } = view.state.selection.main;
  view.dispatch(view.state.update({ changes: { from, to, insert: text } }));
}

function buildCommands(plugins: PluginInfo[]): AppCommand[] {
  return plugins
    .filter((plugin) => plugin.enabled)
    .flatMap((plugin) =>
      plugin.commands.map((command) => ({
        id: `plugin.${plugin.id}.${command.id}`,
        title: `${command.title} (${plugin.name})`,
        category: "Editor" as const,
        hint: plugin.description || undefined,
        run: () => insertText(command.insert),
      })),
    );
}

export const usePluginStore = create<PluginState>((set, get) => ({
  dir: "",
  plugins: [],
  commands: [],
  loaded: false,
  async load() {
    if (get().loaded || !isDesktop) return;
    try {
      const list: PluginList = await backend.pluginsList();
      set({
        dir: list.dir,
        plugins: list.plugins,
        commands: buildCommands(list.plugins),
        loaded: true,
      });
    } catch {
      set({ loaded: true });
    }
  },
  async setEnabled(id, enabled) {
    await backend.pluginSetEnabled(id, enabled);
    const plugins = get().plugins.map((plugin) =>
      plugin.id === id ? { ...plugin, enabled } : plugin,
    );
    set({ plugins, commands: buildCommands(plugins) });
    // Keep the app-store copy in step: a later debounced settings save would
    // otherwise write the stale list back and silently re-enable the plugin.
    useAppStore.setState((state) => ({
      settings: {
        ...state.settings,
        disabledPlugins: plugins.filter((plugin) => !plugin.enabled).map((plugin) => plugin.id),
      },
    }));
  },
}));
