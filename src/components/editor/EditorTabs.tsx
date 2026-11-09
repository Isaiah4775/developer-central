import { Icon } from "@/components/ui/Icon";
import { useAppStore } from "@/state/store";

/** Open editors. Middle-click and the × both close; the dot marks unsaved work. */
export function EditorTabs() {
  const tabs = useAppStore((state) => state.tabs);
  const activeTabId = useAppStore((state) => state.activeTabId);
  const panelVisible = useAppStore((state) => state.panelVisible);
  const setActiveTab = useAppStore((state) => state.setActiveTab);
  const closeTab = useAppStore((state) => state.closeTab);
  const togglePanel = useAppStore((state) => state.togglePanel);
  const openPalette = useAppStore((state) => state.openPalette);

  if (tabs.length === 0) {
    return (
      <div className="tabs">
        <div className="tabs__list" />
        <div className="tabs__actions">
          <button
            className={`icon-button ${panelVisible ? "icon-button--active" : ""}`.trim()}
            onClick={togglePanel}
            title="Toggle panel"
            aria-label="Toggle bottom panel"
          >
            <Icon name="panel-bottom" size={15} />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="tabs">
      <div className="tabs__list" role="tablist" aria-label="Open editors">
        {tabs.map((tab) => {
          const active = tab.id === activeTabId;
          const dirty = tab.content !== tab.savedContent;
          return (
            <div
              key={tab.id}
              role="tab"
              aria-selected={active}
              tabIndex={active ? 0 : -1}
              className={`tab ${active ? "tab--active" : ""}`.trim()}
              title={tab.path}
              onClick={() => setActiveTab(tab.id)}
              onAuxClick={(event) => {
                if (event.button === 1) void closeTab(tab.id);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  setActiveTab(tab.id);
                }
              }}
            >
              <span className="tab__label">{tab.title}</span>
              {dirty ? <span className="tab__dot" aria-label="Unsaved changes" /> : null}
              <button
                className="tab__close"
                aria-label={`Close ${tab.title}`}
                onClick={(event) => {
                  event.stopPropagation();
                  void closeTab(tab.id);
                }}
              >
                <Icon name="close" size={11} />
              </button>
            </div>
          );
        })}
      </div>
      <div className="tabs__actions">
        <button
          className="icon-button"
          onClick={() => openPalette("files")}
          title="Go to file"
          aria-label="Go to file"
        >
          <Icon name="search" size={15} />
        </button>
        <button
          className={`icon-button ${panelVisible ? "icon-button--active" : ""}`.trim()}
          onClick={togglePanel}
          title="Toggle panel"
          aria-label="Toggle bottom panel"
        >
          <Icon name="panel-bottom" size={15} />
        </button>
      </div>
    </div>
  );
}
