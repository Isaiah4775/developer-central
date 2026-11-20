import { OutputPanel } from "@/components/panel/OutputPanel";
import { ProblemsPanel } from "@/components/panel/ProblemsPanel";
import { TerminalPanel } from "@/components/panel/TerminalPanel";
import { GitHubPanel } from "@/components/sidebar/GitHubPanel";
import { GitPanel } from "@/components/sidebar/GitPanel";
import { ToolsPanel } from "@/components/sidebar/ToolsPanel";
import { IntegrationsPanel } from "@/components/sidebar/IntegrationsPanel";
import { DashboardPanel } from "@/components/panel/DashboardPanel";
import { SearchPanel } from "@/components/sidebar/SearchPanel";
import { Icon } from "@/components/ui/Icon";
import { useAppStore } from "@/state/store";
import type { PanelView } from "@/types";

const TABS: { id: PanelView; label: string }[] = [
  { id: "terminal", label: "Terminal" },
  { id: "problems", label: "Problems" },
  { id: "output", label: "Output" },
  { id: "search", label: "Search" },
  { id: "git", label: "Source control" },
  { id: "github", label: "GitHub" },
  { id: "tools", label: "Tools" },
  { id: "integrations", label: "Integrations" },
  { id: "dashboard", label: "Dashboard" },
];

export function BottomPanel() {
  const panelView = useAppStore((state) => state.panelView);
  const showPanel = useAppStore((state) => state.showPanel);
  const togglePanel = useAppStore((state) => state.togglePanel);
  const clearTerminal = useAppStore((state) => state.clearTerminal);
  const clearOutput = useAppStore((state) => state.clearOutput);
  const terminalRunning = useAppStore((state) => state.terminalRunning);
  const terminateTerminal = useAppStore((state) => state.terminateTerminal);
  const refreshGit = useAppStore((state) => state.refreshGit);
  const outputCount = useAppStore((state) => state.output.length);

  return (
    <section className="panel" aria-label="Bottom panel">
      <div className="panel__bar">
        <div className="panel__tabs" role="tablist" aria-label="Panel views">
          {TABS.map((tab) => (
            <button
              key={tab.id}
              role="tab"
              aria-selected={panelView === tab.id}
              className={`panel-tab ${panelView === tab.id ? "panel-tab--active" : ""}`.trim()}
              onClick={() => showPanel(tab.id)}
            >
              {tab.label}
              {tab.id === "output" && outputCount > 0 ? (
                <span className="panel-tab__count">{outputCount}</span>
              ) : null}
            </button>
          ))}
        </div>
        <div className="panel__actions">
          {panelView === "terminal" ? (
            <>
              {terminalRunning ? (
                <button
                  className="icon-button"
                  onClick={() => void terminateTerminal()}
                  title="Terminate command"
                  aria-label="Terminate command"
                >
                  <Icon name="close" size={14} />
                </button>
              ) : null}
            <button
              className="icon-button"
              onClick={clearTerminal}
              title="Clear terminal"
              aria-label="Clear terminal"
            >
              <Icon name="trash" size={14} />
            </button>
            </>
          ) : null}
          {panelView === "output" ? (
            <button
              className="icon-button"
              onClick={clearOutput}
              title="Clear output"
              aria-label="Clear output"
            >
              <Icon name="trash" size={14} />
            </button>
          ) : null}
          {panelView === "git" ? (
            <button
              className="icon-button"
              onClick={() => void refreshGit()}
              title="Refresh git status"
              aria-label="Refresh git status"
            >
              <Icon name="refresh" size={14} />
            </button>
          ) : null}
          <button
            className="icon-button"
            onClick={togglePanel}
            title="Hide panel"
            aria-label="Hide panel"
          >
            <Icon name="close" size={14} />
          </button>
        </div>
      </div>
      <div className="panel__content">
        {panelView === "terminal" ? <TerminalPanel /> : null}
        {panelView === "problems" ? <ProblemsPanel /> : null}
        {panelView === "output" ? <OutputPanel /> : null}
        {panelView === "search" ? <SearchPanel /> : null}
        {panelView === "git" ? <GitPanel /> : null}
        {panelView === "github" ? <GitHubPanel /> : null}
        {panelView === "tools" ? <ToolsPanel /> : null}
        {panelView === "integrations" ? <IntegrationsPanel /> : null}
        {panelView === "dashboard" ? <DashboardPanel /> : null}
      </div>
    </section>
  );
}
