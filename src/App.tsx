import { useEffect } from "react";
import { AiPanel } from "@/components/ai/AiPanel";
import { ChatWorkspace } from "@/components/ai/ChatWorkspace";
import { EditorArea } from "@/components/editor/EditorArea";
import { EditorTabs } from "@/components/editor/EditorTabs";
import { ActivityRail } from "@/components/layout/ActivityRail";
import { StatusBar } from "@/components/layout/StatusBar";
import { TitleBar } from "@/components/layout/TitleBar";
import { BottomPanel } from "@/components/panel/BottomPanel";
import { CommandPalette } from "@/components/palette/CommandPalette";
import { SettingsDialog } from "@/components/settings/SettingsDialog";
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
        <p>Starting Dev Command Center…</p>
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
        </div>
      </div>
      <StatusBar />
      <CommandPalette />
      <SettingsDialog />
      <DialogHost />
      <Toasts />
    </div>
  );
}
