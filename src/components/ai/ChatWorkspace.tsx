import { AiPanel } from "@/components/ai/AiPanel";
import { Icon } from "@/components/ui/Icon";
import { useAiStore } from "@/state/aiStore";
import { useAppStore } from "@/state/store";

/**
 * Full-area chat view. The rail lists every conversation and marks the ones
 * still streaming, so several chats can run at once while you move between them.
 */
export function ChatWorkspace() {
  const ai = useAiStore();
  const setChatFullscreen = useAppStore((state) => state.setChatFullscreen);

  return (
    <div className="chat-workspace">
      <aside className="chat-workspace__rail" aria-label="Conversations">
        <header className="chat-workspace__rail-head">
          <span className="panel-heading__title">Chats</span>
          <span className="spacer" />
          <button
            className="icon-button"
            onClick={() => ai.newChat()}
            title="New chat"
            aria-label="New chat"
          >
            <Icon name="plus" size={14} />
          </button>
        </header>

        <div className="chat-workspace__list">
          {ai.conversations.length === 0 ? (
            <p className="chat-workspace__empty">No chats yet.</p>
          ) : null}
          {ai.conversations.map((chat) => {
            const running = ai.runs[chat.id]?.streaming;
            return (
              <div
                key={chat.id}
                className={`chat-workspace__item ${
                  chat.id === ai.activeId ? "chat-workspace__item--active" : ""
                }`.trim()}
              >
                <button className="chat-workspace__open" onClick={() => ai.openChat(chat.id)}>
                  <span className="truncate">{chat.title}</span>
                  <span className="chat-workspace__meta truncate">
                    {running ? "streaming…" : chat.model}
                  </span>
                </button>
                {running ? (
                  <span className="chat-workspace__dot" aria-label="Streaming" title="Streaming" />
                ) : null}
                <button
                  className="icon-button"
                  onClick={() => ai.deleteChat(chat.id)}
                  aria-label={`Delete ${chat.title}`}
                  title="Delete chat"
                >
                  <Icon name="trash" size={13} />
                </button>
              </div>
            );
          })}
        </div>

        <button
          className="btn btn--sm btn--ghost chat-workspace__dock"
          onClick={() => setChatFullscreen(false)}
        >
          Dock to side
        </button>
      </aside>

      <AiPanel variant="full" />
    </div>
  );
}
