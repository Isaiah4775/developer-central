import { useEffect, useRef, useState } from "react";
import { AgentActivity, AgentUndoBar } from "@/components/ai/AgentActivity";
import { MarkdownView } from "@/components/ai/MarkdownView";
import { Icon } from "@/components/ui/Icon";
import { assembleContext, describeContext } from "@/lib/ai/context";
import { costOf, formatTokens, formatUsd } from "@/lib/ai/cost";
import { resolveProvider } from "@/lib/ai/providers";
import { isAgentBusy, useAgentStore } from "@/state/agentStore";
import { useAiStore } from "@/state/aiStore";
import { UsageDashboard } from "@/components/ai/UsageDashboard";
import { useAppStore } from "@/state/store";
import type { ChatMessage } from "@/types";

/** One completed turn. User text stays literal; assistant text is Markdown. */
function Message({
  message,
  canRegenerate,
  onRegenerate,
}: {
  message: ChatMessage;
  canRegenerate: boolean;
  onRegenerate: () => void;
}) {
  const toast = useAppStore((state) => state.toast);
  const meta: string[] = [];
  if (message.usage) {
    meta.push(`${formatTokens(message.usage.inputTokens)} in`);
    meta.push(`${formatTokens(message.usage.outputTokens)} out`);
  }
  if (typeof message.cost === "number") meta.push(formatUsd(message.cost));
  if (message.stopped) meta.push("stopped");

  const copy = (): void => {
    void navigator.clipboard
      .writeText(message.content)
      .then(() => toast("success", "Message copied"))
      .catch(() => toast("error", "Could not copy the message"));
  };

  return (
    <article className={`ai-msg ai-msg--${message.role}`}>
      <span className="ai-msg__role">{message.role === "user" ? "You" : "Assistant"}</span>
      {message.role === "user" ? (
        <p className="ai-msg__user">{message.content}</p>
      ) : (
        <div className="ai-msg__body">
          {message.content ? <MarkdownView source={message.content} /> : null}
        </div>
      )}
      {message.error ? <p className="ai-msg__error">{message.error}</p> : null}
      {meta.length > 0 ? (
        <div className="ai-msg__meta">
          {meta.map((item, index) => (
            <span key={`${item}-${index}`}>{item}</span>
          ))}
        </div>
      ) : null}
      {message.attachments && message.attachments.length > 0 ? (
        <div className="ai-msg__meta">
          {message.attachments.map((attachment, index) => (
            <span key={`${attachment.label}-${index}`}>{attachment.label}</span>
          ))}
        </div>
      ) : null}
      <div className="ai-msg__actions">
        <button
          className="ai-msg__action"
          onClick={copy}
          title="Copy message"
          aria-label="Copy message"
        >
          <Icon name="copy" size={12} />
        </button>
        {message.role === "assistant" ? (
          <button
            className="ai-msg__action"
            onClick={onRegenerate}
            disabled={!canRegenerate}
            title="Discard this reply and ask again"
            aria-label="Regenerate reply"
          >
            <Icon name="refresh" size={12} />
          </button>
        ) : null}
      </div>
    </article>
  );
}

/**
 * The chat surface. It renders whatever conversation is active, and its stream
 * state comes from that conversation's own run, so chats keep streaming while
 * you work in another one.
 */
export function AiPanel({ variant = "docked" }: { variant?: "docked" | "full" }) {
  const ai = useAiStore();
  const agent = useAgentStore();
  const agentBusy = isAgentBusy(agent.status);
  const providers = useAppStore((state) => state.settings.ai.providers);
  const activeProviderId = useAppStore((state) => state.settings.ai.activeProvider);
  const aiEnabled = useAppStore((state) => state.settings.ai.enabled);
  const allowEdits = useAppStore((state) => state.settings.ai.allowEdits !== false);
  const updateSettings = useAppStore((state) => state.updateSettings);
  const tabs = useAppStore((state) => state.tabs);
  const activeTabId = useAppStore((state) => state.activeTabId);
  const project = useAppStore((state) => state.project);
  const setAiOpen = useAppStore((state) => state.setAiOpen);
  const setSettingsOpen = useAppStore((state) => state.setSettingsOpen);
  const toggleChatFullscreen = useAppStore((state) => state.toggleChatFullscreen);

  const [draft, setDraft] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false);
  const [showUsage, setShowUsage] = useState(false);
  const transcript = useRef<HTMLDivElement>(null);
  const requestedProject = useRef<string | null>(null);

  const enabledProviders = providers.filter((item) => item.enabled);
  const defaultTarget = resolveProvider(providers, activeProviderId);
  const selectedId = enabledProviders.some((item) => item.id === activeProviderId)
    ? activeProviderId
    : (enabledProviders[0]?.id ?? "");
  const conversation = ai.conversations.find((item) => item.id === ai.activeId) ?? null;
  const run = conversation ? (ai.runs[conversation.id] ?? null) : null;
  const streaming = run?.streaming ?? false;
  const streamText = run?.text ?? "";
  const streamError = run?.error ?? ai.sendError;
  const running = ai.conversations.filter((item) => ai.runs[item.id]?.streaming).length;

  const activeTab = tabs.find((tab) => tab.id === activeTabId) ?? null;
  const built = assembleContext(ai.context, tabs, activeTab, ai.projectFiles);
  const messages = conversation?.messages ?? [];
  const sessionCost = costOf(ai.usage.total, defaultTarget);

  // Load the project snapshot whenever a project is open; it is always part of
  // chat and agent context.
  const projectLoading = ai.projectLoading;
  const projectFilesPath = ai.projectFilesPath;
  const loadProjectFiles = ai.loadProjectFiles;
  useEffect(() => {
    if (!project) {
      requestedProject.current = null;
      if (projectFilesPath !== null || ai.projectFiles.length > 0) {
        useAiStore.setState({
          projectFiles: [],
          projectFilesPath: null,
          projectLoadError: null,
        });
      }
      return;
    }
    if (projectFilesPath === project.path) {
      requestedProject.current = project.path;
      return;
    }
    if (requestedProject.current !== project.path && !projectLoading) {
      requestedProject.current = project.path;
      void loadProjectFiles();
    }
  }, [project, projectLoading, projectFilesPath, ai.projectFiles.length, loadProjectFiles]);

  // A finished run belongs to its chat; switching chats should not carry its
  // task and steps into the next conversation.
  useEffect(() => {
    if (!isAgentBusy(useAgentStore.getState().status)) useAgentStore.getState().reset();
  }, [ai.activeId]);

  useEffect(() => {
    const node = transcript.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [streamText, streaming, agent.steps.length, messages.length]);

  const submit = async (): Promise<void> => {
    const text = draft.trim();
    if (!text || streaming || agentBusy) return;
    setDraft("");
    if (agent.enabled) await agent.start(text);
    else await ai.send(text);
  };

  /** Choosing a model is a plain setting, not a routing decision. */
  const setModel = (id: string): void => {
    if (!id) return;
    updateSettings((current) => ({
      ...current,
      ai: { ...current.ai, activeProvider: id },
    }));
  };

  return (
    <section
      className={`ai ${variant === "full" ? "ai--full" : ""}`.trim()}
      aria-label="AI workspace"
    >
      <div className="ai__header">
        <Icon name="sparkles" size={13} />
        <span className="ai__title">AI</span>
        {running > 0 ? (
          <span className="ai__running" title={`${running} chat(s) streaming`}>
            {running} running
          </span>
        ) : null}
        <span className="spacer" />
        {variant === "full" ? (
          <button
            className="icon-button"
            onClick={toggleChatFullscreen}
            aria-label="Dock chats to the side"
            title="Dock chats to the side"
          >
            <Icon name="panel-left" size={14} />
          </button>
        ) : (
          <>
            <button
              className="icon-button"
              onClick={() => setHistoryOpen((open) => !open)}
              aria-label="Conversations"
              aria-expanded={historyOpen}
              title="Conversations"
            >
              <Icon name="panel-left" size={14} />
            </button>
            <button
              className="icon-button"
              onClick={toggleChatFullscreen}
              aria-label="Open chats in the main area"
              title="Open chats in the main area"
            >
              <Icon name="box" size={14} />
            </button>
          </>
        )}
        <button
          className="icon-button"
          onClick={() => {
            ai.newChat();
            setHistoryOpen(false);
          }}
          aria-label="New chat"
          title="New chat"
        >
          <Icon name="plus" size={14} />
        </button>
        {variant === "docked" ? (
          <button
            className="icon-button"
            onClick={() => setAiOpen(false)}
            aria-label="Close AI workspace"
            title="Close AI workspace"
          >
            <Icon name="close" size={14} />
          </button>
        ) : null}
      </div>

      <div className="ai-model">
        <label className="ai-model__label" htmlFor="ai-model-pick">
          Model
        </label>
        <select
          id="ai-model-pick"
          className="ai__select ai-model__select"
          value={selectedId}
          disabled={enabledProviders.length === 0}
          onChange={(event) => setModel(event.target.value)}
          title="You choose the model for every request"
        >
          {enabledProviders.length === 0 ? <option value="">No enabled provider</option> : null}
          {enabledProviders.map((item) => (
            <option key={item.id} value={item.id}>
              {item.label} · {item.model}
            </option>
          ))}
        </select>
        <button
          className={`ai-mode ai-mode--agent ${agent.enabled ? "ai-mode--active" : ""}`.trim()}
          aria-pressed={agent.enabled}
          title="Agent mode: inspect the project, edit files and run tests with your approval"
          onClick={() => agent.setEnabled(!agent.enabled)}
        >
          Agent
        </button>
      </div>

      <AgentActivity />
      <AgentUndoBar />

      {historyOpen && variant === "docked" ? (
        <div className="ai__history" role="group" aria-label="Saved conversations">
          {ai.conversations.length === 0 ? (
            <p className="ai__history-empty">No conversations yet.</p>
          ) : (
            ai.conversations.map((chat) => {
              const chatRunning = ai.runs[chat.id]?.streaming;
              return (
                <div
                  key={chat.id}
                  className={`ai__history-row ${chat.id === ai.activeId ? "ai__history-row--active" : ""}`.trim()}
                >
                  <button
                    className="ai__history-open"
                    onClick={() => {
                      ai.openChat(chat.id);
                      setHistoryOpen(false);
                    }}
                    title={chat.title}
                  >
                    <span className="truncate">{chat.title}</span>
                    <span className="ai__history-model truncate">
                      {chatRunning ? "streaming…" : chat.model}
                    </span>
                  </button>
                  <button
                    className="icon-button"
                    onClick={() => ai.deleteChat(chat.id)}
                    aria-label={`Delete ${chat.title}`}
                    title="Delete conversation"
                  >
                    <Icon name="trash" size={13} />
                  </button>
                </div>
              );
            })
          )}
        </div>
      ) : null}

      <div className="ai__transcript" ref={transcript}>
        <div className="ai__column">
          {messages.length === 0 && !streaming && !streamText ? (
            <div className="ai__empty">
              <span className="ai__empty-title">
                {defaultTarget ? "Ask about this code" : "No provider configured"}
              </span>
              <p>
                {defaultTarget
                  ? allowEdits
                    ? "The open project is always in context. Ask a question or request a change, then review the diff before it touches disk."
                    : "The open project is always in context. Ask a question and replies stream from the selected model."
                  : "Add a provider, enable it and save its key in Settings → AI providers."}
              </p>
              {!defaultTarget || !aiEnabled ? (
                <button className="btn btn--sm" onClick={() => setSettingsOpen(true)}>
                  Open AI settings
                </button>
              ) : null}
            </div>
          ) : (
            messages.map((message, index) => (
              <Message
                key={message.id}
                message={message}
                canRegenerate={
                  message.role === "assistant" && !streaming && index === messages.length - 1
                }
                onRegenerate={() => void ai.retry()}
              />
            ))
          )}

          {streaming ? (
            <article className="ai-msg ai-msg--assistant">
              <span className="ai-msg__role">Assistant</span>
              <div className="ai-msg__body">
                {streamText ? (
                  <MarkdownView source={streamText} live />
                ) : (
                  <p className="ai-msg__thinking">Thinking…</p>
                )}
                <span className="ai-caret" aria-hidden="true" />
              </div>
            </article>
          ) : null}

          {streamError ? (
            <div className="ai__error" role="alert">
              <Icon name="alert" size={13} />
              <span>{streamError}</span>
              <button
                className="btn btn--sm"
                onClick={() => void ai.retry()}
                disabled={messages.length === 0}
              >
                Retry
              </button>
            </div>
          ) : null}
        </div>
      </div>

      <div className="ai-context">
        <button
          className={`ai-chip ${ai.context.openFiles ? "ai-chip--on" : ""}`.trim()}
          aria-pressed={ai.context.openFiles}
          onClick={() => ai.toggleContext("openFiles")}
        >
          Open tabs
        </button>
        {project && ai.projectLoadError ? (
          <span className="ai-context__error" role="alert">
            Project context unavailable: {ai.projectLoadError}
            <button
              className="btn btn--sm"
              onClick={() => void loadProjectFiles()}
              disabled={projectLoading}
            >
              Retry
            </button>
          </span>
        ) : null}
        <span className="ai-context__summary">{describeContext(built)}</span>
      </div>

      <div className={`ai-input ${variant === "full" ? "ai-input--full" : ""}`.trim()}>
        <textarea
          className="ai-input__field"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              void submit();
            }
          }}
          placeholder={
            agent.enabled
              ? agentBusy
                ? "Agent working — press Stop to end the run"
                : defaultTarget
                  ? "Describe a task for the agent…  (⏎ start)"
                  : "Add and enable a provider first"
              : defaultTarget
                ? "Ask about this project…  (⏎ send, ⇧⏎ newline)"
                : "Add and enable a provider first"
          }
          rows={3}
          spellCheck={false}
          aria-label={agent.enabled ? "Task for the agent" : "Message the assistant"}
        />
        <div className="ai-input__actions">
          <button
            type="button"
            className="btn btn--sm ai-input__usage"
            onClick={() => setShowUsage((open) => !open)}
            aria-expanded={showUsage}
          >
            {formatTokens(ai.usage.total.inputTokens + ai.usage.total.outputTokens)} tokens ·{" "}
            {formatUsd(sessionCost)}
          </button>
          {showUsage ? <UsageDashboard onClose={() => setShowUsage(false)} /> : null}
          {streaming ? (
            <button
              className="btn btn--sm btn--danger"
              onClick={() => void ai.stop(conversation?.id)}
            >
              Stop
            </button>
          ) : (
            <button
              className="btn btn--sm btn--primary"
              onClick={() => void submit()}
              disabled={!draft.trim() || !defaultTarget || agentBusy}
            >
              {agentBusy ? "Working…" : agent.enabled ? "Run agent" : "Send"}
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
