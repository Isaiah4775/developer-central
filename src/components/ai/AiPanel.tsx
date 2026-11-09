import { useEffect, useRef, useState } from "react";
import { MarkdownView } from "@/components/ai/MarkdownView";
import { Icon } from "@/components/ui/Icon";
import { assembleContext, describeContext } from "@/lib/ai/context";
import { costOf, formatTokens, formatUsd } from "@/lib/ai/cost";
import { resolveProvider } from "@/lib/ai/providers";
import { useAiStore } from "@/state/aiStore";
import { useAppStore } from "@/state/store";
import type { ChatMessage } from "@/types";

const CONTEXT_TOGGLES: { key: "activeFile" | "openFiles" | "project"; label: string }[] = [
  { key: "activeFile", label: "Active file" },
  { key: "openFiles", label: "Open tabs" },
  { key: "project", label: "Whole project" },
];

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

export function AiPanel() {
  const ai = useAiStore();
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

  const [draft, setDraft] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false);
  const transcript = useRef<HTMLDivElement>(null);

  const provider = resolveProvider(providers, activeProviderId);
  const conversation = ai.conversations.find((item) => item.id === ai.activeId) ?? null;
  const activeTab = tabs.find((tab) => tab.id === activeTabId) ?? null;
  const built = assembleContext(ai.context, tabs, activeTab, ai.projectFiles);
  const messages = conversation?.messages ?? [];
  const sessionCost = costOf(ai.usage.total, provider);

  // "Whole project" reads the tree lazily, the first time it is attached.
  const projectAttached = ai.context.project !== false;
  const fileCount = ai.projectFiles.length;
  const projectLoading = ai.projectLoading;
  const loadProjectFiles = ai.loadProjectFiles;
  useEffect(() => {
    if (projectAttached && project && fileCount === 0 && !projectLoading) {
      void loadProjectFiles();
    }
  }, [projectAttached, project, fileCount, projectLoading, loadProjectFiles]);

  useEffect(() => {
    const node = transcript.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [ai.streamText, ai.streaming, messages.length]);

  const submit = async (): Promise<void> => {
    const text = draft.trim();
    if (!text || ai.streaming) return;
    setDraft("");
    await ai.send(text);
  };

  return (
    <section className="ai" aria-label="AI workspace">
      <div className="ai__header">
        <Icon name="sparkles" size={13} />
        <span className="ai__title">AI</span>
        <select
          className="ai__select"
          aria-label="Provider"
          value={provider?.id ?? ""}
          disabled={providers.length === 0}
          onChange={(event) =>
            updateSettings((current) => ({
              ...current,
              ai: { ...current.ai, activeProvider: event.target.value },
            }))
          }
        >
          {providers.map((item) => (
            <option key={item.id} value={item.id}>
              {item.label}
            </option>
          ))}
        </select>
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
          onClick={() => {
            ai.newChat();
            setHistoryOpen(false);
          }}
          aria-label="New chat"
          title="New chat"
        >
          <Icon name="plus" size={14} />
        </button>
        <button
          className="icon-button"
          onClick={() => setAiOpen(false)}
          aria-label="Close AI workspace"
          title="Close AI workspace"
        >
          <Icon name="close" size={14} />
        </button>
      </div>

      {historyOpen ? (
        <div className="ai__history" role="group" aria-label="Saved conversations">
          {ai.conversations.length === 0 ? (
            <p className="ai__history-empty">No conversations yet.</p>
          ) : (
            ai.conversations.map((chat) => (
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
                  <span className="ai__history-model truncate">{chat.model}</span>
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
            ))
          )}
        </div>
      ) : null}

      <div className="ai__transcript" ref={transcript}>
        {messages.length === 0 && !ai.streaming && !ai.streamText ? (
          <div className="ai__empty">
            <span className="ai__empty-title">
              {provider ? "Ask about this code" : "No provider configured"}
            </span>
            <p>
              {provider
                ? allowEdits
                  ? "Attach context below, then ask a question — or ask for a change and review the diff before it touches disk."
                  : "Attach context below, then ask a question. Replies stream from the provider you picked."
                : "Add a provider and save its key in Settings → AI providers."}
            </p>
            {!provider || !aiEnabled ? (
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
                message.role === "assistant" && !ai.streaming && index === messages.length - 1
              }
              onRegenerate={() => void ai.retry()}
            />
          ))
        )}

        {ai.streaming ? (
          <article className="ai-msg ai-msg--assistant">
            <span className="ai-msg__role">Assistant</span>
            <div className="ai-msg__body">
              {ai.streamText ? (
                <MarkdownView source={ai.streamText} live />
              ) : (
                <p className="ai-msg__thinking">Thinking…</p>
              )}
              <span className="ai-caret" aria-hidden="true" />
            </div>
          </article>
        ) : null}

        {ai.streamError ? (
          <div className="ai__error" role="alert">
            <Icon name="alert" size={13} />
            <span>{ai.streamError}</span>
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

      <div className="ai-context">
        {CONTEXT_TOGGLES.map((toggle) => (
          <button
            key={toggle.key}
            className={`ai-chip ${ai.context[toggle.key] ? "ai-chip--on" : ""}`.trim()}
            aria-pressed={ai.context[toggle.key]}
            onClick={() => ai.toggleContext(toggle.key)}
          >
            {toggle.label}
          </button>
        ))}
        <button
          className={`ai-chip ${ai.context.selection ? "ai-chip--on" : ""}`.trim()}
          aria-pressed={Boolean(ai.context.selection)}
          onClick={() => {
            if (ai.context.selection) ai.clearSelection();
            else ai.captureSelection();
          }}
          title={
            ai.context.selection
              ? ai.context.selection.path
              : "Attach the editor selection, if any"
          }
        >
          {ai.context.selection ? "Selection attached" : "Attach selection"}
        </button>
        <span className="ai-context__summary">{describeContext(built)}</span>
      </div>

      <div className="ai-input">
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
            provider ? "Ask about this project…  (⏎ send, ⇧⏎ newline)" : "Add a provider first"
          }
          rows={3}
          spellCheck={false}
          aria-label="Message the assistant"
        />
        <div className="ai-input__actions">
          <span className="ai-input__usage">
            {formatTokens(ai.usage.total.inputTokens + ai.usage.total.outputTokens)} tokens ·{" "}
            {formatUsd(sessionCost)}
          </span>
          {ai.streaming ? (
            <button className="btn btn--sm btn--danger" onClick={() => void ai.stop()}>
              Stop
            </button>
          ) : (
            <button
              className="btn btn--sm btn--primary"
              onClick={() => void submit()}
              disabled={!draft.trim() || !provider}
            >
              Send
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
