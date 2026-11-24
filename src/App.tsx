import { Suspense, lazy, useEffect } from "react";
import { EditorArea } from "@/components/editor/EditorArea";
import { EditorTabs } from "@/components/editor/EditorTabs";
import { ActivityRail } from "@/components/layout/ActivityRail";
import { StatusBar } from "@/components/layout/StatusBar";
import { TitleBar } from "@/components/layout/TitleBar";
import { BottomPanel } from "@/components/panel/BottomPanel";
import { Sidebar } from "@/components/sidebar/Sidebar";
import { DialogHost } from "@/components/ui/DialogHost";
import { SplitPane } from "@/components/ui/SplitPane";
import { Toasts } from "@/components/ui/Toasts";
import { useAppLifecycle } from "@/hooks/useAppLifecycle";
import { useGlobalShortcuts } from "@/hooks/useGlobalShortcuts";
import { useSessionPersistence } from "@/hooks/useSessionPersistence";
import { useAiStore } from "@/state/aiStore";
import { usePluginStore } from "@/state/pluginStore";
import { useAppStore } from "@/state/store";

/**
 * Heavy surfaces are split out of the initial bundle so startup only pays for
 * the editor shell; each loads on first use (see vite manualChunks).
 */
const AiPanel = lazy(() =>
  import("@/components/ai/AiPanel").then((module) => ({ default: module.AiPanel })),
);
const ChatWorkspace = lazy(() =>
  import("@/components/ai/ChatWorkspace").then((module) => ({ default: module.ChatWorkspace })),
);
const CommandPalette = lazy(() =>
  import("@/components/palette/CommandPalette").then((module) => ({
    default: module.CommandPalette,
  })),
);
const SettingsDialog = lazy(() =>
  import("@/components/settings/SettingsDialog").then((module) => ({
    default: module.SettingsDialog,
  })),
);

/** Editor column: open tabs, the editor, and the collapsible bottom panel. */
function EditorColumn() {
  const panelVisible = useAppStore((state) => state.panelVisible);
  const panelHeight = useAppStore((state) => state.panelHeight);
  const setPanelHeight = useAppStore((state) => state.setPanelHeight);

  return (
    <div className="editor-column">
      <EditorTabs />
      {panelVisible ? (
        <SplitPane
          direction="column"
          size={panelHeight}
          min={120}
          max={560}
          sizeTarget="second"
          onResize={setPanelHeight}
          label="Resize bottom panel"
          first={<EditorArea />}
          second={<BottomPanel />}
        />
      ) : (
        <EditorArea />
      )}
    </div>
  );
}

export default function App() {
  useGlobalShortcuts();
  useAppLifecycle();
  useSessionPersistence();

  const ready = useAppStore((state) => state.ready);
  const bootstrap = useAppStore((state) => state.bootstrap);
  const sidebarVisible = useAppStore((state) => state.sidebarVisible);
  const sidebarWidth = useAppStore((state) => state.sidebarWidth);
  const setSidebarWidth = useAppStore((state) => state.setSidebarWidth);
  const aiVisible = useAppStore((state) => state.aiVisible);
  const aiWidth = useAppStore((state) => state.aiWidth);
  const setAiWidth = useAppStore((state) => state.setAiWidth);
  const chatFullscreen = useAppStore((state) => state.chatFullscreen);
  const paletteOpen = useAppStore((state) => state.paletteOpen);
  const settingsOpen = useAppStore((state) => state.settingsOpen);

  useEffect(() => {
    void bootstrap();
    // Conversations and token totals survive a reload; the transcript itself is
    // only ever rendered from stored state, never replayed as a live stream.
    useAiStore.getState().bootstrap();
    void usePluginStore.getState().load();
  }, [bootstrap]);

  if (!ready) {
    return (
      <div className="boot">
        <span className="logo">◆</span>
        <p>Starting Developer Central…</p>
      </div>
    );
  }

  const shell = sidebarVisible ? (
    <SplitPane
      direction="row"
      size={sidebarWidth}
      min={200}
      max={480}
      sizeTarget="first"
      onResize={setSidebarWidth}
      label="Resize sidebar"
      first={<Sidebar />}
      second={<EditorColumn />}
    />
  ) : (
    <EditorColumn />
  );

  return (
    <div className="app-shell">
      <TitleBar />
      <div className="workspace">
        <ActivityRail />
        <div className="workspace__main">
          <Suspense fallback={<div className="boot">Loading workspace…</div>}>
            {chatFullscreen ? (
              <ChatWorkspace />
            ) : aiVisible ? (
              <SplitPane
                direction="row"
                size={aiWidth}
                min={320}
                max={720}
                sizeTarget="second"
                onResize={setAiWidth}
                label="Resize AI workspace"
                first={shell}
                second={<AiPanel />}
              />
            ) : (
              shell
            )}
          </Suspense>
        </div>
      </div>
      <StatusBar />
      <Suspense fallback={null}>
        {paletteOpen ? <CommandPalette /> : null}
        {settingsOpen ? <SettingsDialog /> : null}
      </Suspense>
      <DialogHost />
      <Toasts />
    </div>
  );
}
