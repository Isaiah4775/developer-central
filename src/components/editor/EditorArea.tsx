import { Fragment } from "react";
import { CodeEditor } from "@/components/editor/CodeEditor";
import { WelcomeView } from "@/components/editor/WelcomeView";
import { languageLabel } from "@/lib/languages";
import { useAppStore } from "@/state/store";

export function EditorArea() {
  const tabs = useAppStore((state) => state.tabs);
  const activeTabId = useAppStore((state) => state.activeTabId);
  const settings = useAppStore((state) => state.settings);
  const activeTab = tabs.find((tab) => tab.id === activeTabId) ?? null;

  if (!activeTab) {
    return (
      <div className="editor-area">
        <WelcomeView />
      </div>
    );
  }

  const segments = activeTab.path.split("/");
  const dirty = activeTab.content !== activeTab.savedContent;

  return (
    <div className="editor-area">
      <div className="breadcrumb">
        {segments.map((segment, index) => (
          <Fragment key={`${segment}-${index}`}>
            {index > 0 ? <span className="breadcrumb__sep">/</span> : null}
            <span className="breadcrumb__item">{segment}</span>
          </Fragment>
        ))}
        {dirty ? <span className="tab__dot" aria-label="Unsaved changes" /> : null}
        <span className="breadcrumb__lang">{languageLabel(activeTab.language)}</span>
      </div>
      <CodeEditor tab={activeTab} settings={settings} />
    </div>
  );
}
