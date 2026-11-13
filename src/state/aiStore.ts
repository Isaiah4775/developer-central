/**
 * AI workspace state: conversations, streaming transcript, context and usage.
 *
 * There is no router here by design: the model is whatever the user picked in
 * the panel. This module's only job is to turn that choice into a streamed
 * request and record what came back.
 */
import { create } from "zustand";
import { getActiveEditorView } from "@/editor/bridge";
import {
  assembleContext,
  DEFAULT_CONTEXT,
  type ContextOptions,
  type ProjectFile,
} from "@/lib/ai/context";
import { EDIT_PROTOCOL } from "@/lib/ai/edits";
import { addUsage, costOf, EMPTY_USAGE } from "@/lib/ai/cost";
import { resolveProvider } from "@/lib/ai/providers";
import { useAppStore } from "@/state/store";
import * as ai from "@/services/ai";
import * as backend from "@/services/backend";
import type { AiProviderConfig, AiUsage, ChatMessage, Conversation } from "@/types";

const CHATS_KEY = "dcc.ai.chats";
const USAGE_KEY = "dcc.ai.usage";
const MAX_CHATS = 40;
const MAX_MESSAGES = 200;

interface UsageTotals {
  /** Since the app launched. */
  session: AiUsage;
  /** Persisted across launches. */
  total: AiUsage;
}

let sequence = 0;
const nextId = (prefix: string): string =>
  `${prefix}-${Date.now().toString(36)}-${(sequence += 1).toString(36)}`;

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage can be full or unavailable; the session still works */
  }
}

export interface AiChatState {
  conversations: Conversation[];
  activeId: string | null;
  context: ContextOptions;
  projectFiles: ProjectFile[];
  projectLoading: boolean;

  streaming: boolean;
  streamText: string;
  streamError: string | null;
  pendingUsage: AiUsage | null;
  stopRequested: boolean;
  usage: UsageTotals;

  bootstrap: () => void;
  newChat: () => void;
  openChat: (id: string) => void;
  deleteChat: (id: string) => void;
  toggleContext: (key: "activeFile" | "openFiles" | "project") => void;
  captureSelection: () => void;
  clearSelection: () => void;
  loadProjectFiles: () => Promise<void>;
  send: (text: string) => Promise<void>;
  stop: () => Promise<void>;
  retry: () => Promise<void>;
}

let activeStream: ai.ActiveStream | null = null;

function systemPromptFor(contextText: string): string {
  const settings = useAppStore.getState().settings;
  const base = settings.ai.systemPrompt.trim();
  const parts = [
    base,
    "You are the coding assistant inside a desktop developer command center. Prefer precise, runnable code and keep explanations short.",
  ].filter(Boolean);
  // The edit protocol is what makes Stage 3 proposals parseable; only offer it
  // when the user has allowed the assistant to propose file changes.
  if (settings.ai.allowEdits !== false) parts.push(EDIT_PROTOCOL);
  if (contextText) {
    parts.push(`The user attached this project context:\n\n${contextText}`);
  }
  return parts.join("\n\n");
}

const BRIDGE_MISSING =
  "The AI bridge only exists in the desktop app. Launch it with `npm run tauri dev`.";

/**
 * The model the user picked. `resolveProvider` keeps a disabled or missing
 * selection usable by falling back to the first enabled provider.
 */
export function resolveAgentProvider(): AiProviderConfig | null {
  const settings = useAppStore.getState().settings;
  return resolveProvider(settings.ai.providers, settings.ai.activeProvider);
}

/** Tauri IPC failures surface as internals; say what the user can act on. */
function friendlyStreamError(message: string): string {
  if (/transformCallback|__TAURI_INTERNALS__|desktop bridge/i.test(message)) {
    return BRIDGE_MISSING;
  }
  return message;
}

function startTurn(
  conversationId: string,
  provider: AiProviderConfig,
  contextText: string,
): void {
  const conversation = useAiStore
    .getState()
    .conversations.find((item) => item.id === conversationId);
  if (!conversation) return;

  if (!useAppStore.getState().settings.ai.enabled) {
    useAiStore.setState({
      streaming: false,
      streamError: "The AI assistant is turned off. Enable it in Settings → AI providers.",
    });
    return;
  }

  const requestId = nextId("req");
  useAiStore.setState({
    streaming: true,
    streamText: "",
    streamError: null,
    pendingUsage: null,
    stopRequested: false,
  });

  if (!backend.isDesktop) {
    useAiStore.setState({ streaming: false, streamError: BRIDGE_MISSING });
    return;
  }

  try {
    activeStream = ai.startStream(
      requestId,
      ai.payloadFor(provider, conversation.messages, systemPromptFor(contextText)),
      {
        onDelta: (chunk) =>
          useAiStore.setState((state) => ({ streamText: state.streamText + chunk })),
        onUsage: (usage) => useAiStore.setState({ pendingUsage: usage }),
        onDone: () => finalizeTurn(conversationId, provider, null),
        onError: (message) => finalizeTurn(conversationId, provider, friendlyStreamError(message)),
      },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    finalizeTurn(conversationId, provider, friendlyStreamError(message));
  }
}

function finalizeTurn(
  conversationId: string,
  provider: AiProviderConfig,
  error: string | null,
): void {
  const state = useAiStore.getState();
  const usage = state.pendingUsage;
  const stopped = state.stopRequested && !error;

  const message: ChatMessage = {
    id: nextId("msg"),
    role: "assistant",
    content: state.streamText,
    createdAt: Date.now(),
    usage: usage ?? undefined,
    cost: usage ? costOf(usage, provider) : undefined,
    error: error ?? undefined,
    stopped: stopped || undefined,
  };

  const conversations = state.conversations.map((item) =>
    item.id === conversationId
      ? { ...item, updatedAt: Date.now(), messages: [...item.messages, message].slice(-MAX_MESSAGES) }
      : item,
  );

  const usageTotals: UsageTotals = usage
    ? {
        session: addUsage(state.usage.session, usage),
        total: addUsage(state.usage.total, usage),
      }
    : state.usage;

  writeJson(CHATS_KEY, conversations.slice(0, MAX_CHATS));
  writeJson(USAGE_KEY, usageTotals);

  activeStream = null;
  useAiStore.setState({
    conversations,
    usage: usageTotals,
    streaming: false,
    streamText: "",
    pendingUsage: null,
    stopRequested: false,
    streamError: error,
  });
}

export const useAiStore = create<AiChatState>((set, get) => ({
  conversations: [],
  activeId: null,
  context: DEFAULT_CONTEXT,
  projectFiles: [],
  projectLoading: false,

  streaming: false,
  streamText: "",
  streamError: null,
  pendingUsage: null,
  stopRequested: false,
  usage: readJson<UsageTotals>(USAGE_KEY, {
    session: { ...EMPTY_USAGE },
    total: { ...EMPTY_USAGE },
  }),

  bootstrap() {
    const conversations = readJson<Conversation[]>(CHATS_KEY, []);
    set({
      conversations,
      activeId: conversations[0]?.id ?? null,
      usage: readJson<UsageTotals>(USAGE_KEY, {
        session: { ...EMPTY_USAGE },
        total: { ...EMPTY_USAGE },
      }),
    });
  },

  newChat() {
    set({ activeId: null, streamError: null });
  },

  openChat(id) {
    set({ activeId: id, streamError: null });
  },

  deleteChat(id) {
    const conversations = get().conversations.filter((item) => item.id !== id);
    writeJson(CHATS_KEY, conversations);
    set({
      conversations,
      activeId: get().activeId === id ? (conversations[0]?.id ?? null) : get().activeId,
    });
  },

  toggleContext(key) {
    const context = { ...get().context, [key]: !get().context[key] };
    set({ context });
    if (key === "project" && context.project && get().projectFiles.length === 0) {
      void get().loadProjectFiles();
    }
  },

  captureSelection() {
    const view = getActiveEditorView();
    const app = useAppStore.getState();
    const tab = app.tabs.find((item) => item.id === app.activeTabId) ?? null;
    if (!view || !tab) return;
    const range = view.state.selection.main;
    if (range.empty) {
      set((state) => ({ context: { ...state.context, selection: null } }));
      return;
    }
    const text = view.state.sliceDoc(range.from, range.to);
    set((state) => ({
      context: { ...state.context, selection: { path: tab.path, text } },
    }));
  },

  clearSelection() {
    set((state) => ({ context: { ...state.context, selection: null } }));
  },

  async loadProjectFiles() {
    if (!backend.isDesktop) return;
    set({ projectLoading: true });
    try {
      const files = await backend.projectSnapshot();
      set({ projectFiles: files });
    } catch {
      set({ projectFiles: [] });
    } finally {
      set({ projectLoading: false });
    }
  },

  async send(text) {
    const content = text.trim();
    if (!content || get().streaming) return;

    const settings = useAppStore.getState().settings;
    if (!settings.ai.enabled) {
      set({
        streaming: false,
        streamError: "The AI assistant is turned off. Enable it in Settings → AI providers.",
      });
      return;
    }
    const provider = resolveProvider(settings.ai.providers, settings.ai.activeProvider);
    if (!provider) {
      set({ streamError: "Add and enable a provider in Settings → AI providers." });
      return;
    }

    const app = useAppStore.getState();
    const activeTab = app.tabs.find((item) => item.id === app.activeTabId) ?? null;
    const built = assembleContext(get().context, app.tabs, activeTab, get().projectFiles);

    const userMessage: ChatMessage = {
      id: nextId("msg"),
      role: "user",
      content,
      createdAt: Date.now(),
      attachments: built.attachments.length > 0 ? built.attachments : undefined,
    };

    const existing = get().conversations.find((item) => item.id === get().activeId);
    let conversationId: string;

    if (!existing) {
      const conversation: Conversation = {
        id: nextId("chat"),
        title: content.split("\n")[0].slice(0, 64) || "New conversation",
        createdAt: Date.now(),
        updatedAt: Date.now(),
        providerId: provider.id,
        model: provider.model,
        messages: [userMessage],
      };
      conversationId = conversation.id;
      set((state) => ({
        conversations: [conversation, ...state.conversations].slice(0, MAX_CHATS),
        activeId: conversation.id,
      }));
    } else {
      conversationId = existing.id;
      set((state) => ({
        conversations: state.conversations.map((item) =>
          item.id === conversationId
            ? {
                ...item,
                updatedAt: Date.now(),
                providerId: provider.id,
                model: provider.model,
                messages: [...item.messages, userMessage].slice(-MAX_MESSAGES),
              }
            : item,
        ),
      }));
    }

    set({ streamError: null });
    startTurn(conversationId, provider, built.text);
  },

  async stop() {
    if (!get().streaming) return;
    set({ stopRequested: true });
    await activeStream?.stop();
  },

  async retry() {
    const state = get();
    if (state.streaming) return;

    const conversation = state.conversations.find((item) => item.id === state.activeId);
    if (!conversation) return;

    const settings = useAppStore.getState().settings;
    const provider = resolveProvider(settings.ai.providers, settings.ai.activeProvider);
    if (!provider) {
      set({ streamError: "Add and enable a provider in Settings → AI providers." });
      return;
    }

    const messages = [...conversation.messages];
    while (messages.length > 0 && messages[messages.length - 1].role === "assistant") {
      messages.pop();
    }
    if (messages.length === 0) return;

    set({
      conversations: state.conversations.map((item) =>
        item.id === conversation.id
          ? { ...item, providerId: provider.id, model: provider.model, messages }
          : item,
      ),
      streamError: null,
    });

    const app = useAppStore.getState();
    const activeTab = app.tabs.find((item) => item.id === app.activeTabId) ?? null;
    const built = assembleContext(get().context, app.tabs, activeTab, get().projectFiles);
    startTurn(conversation.id, provider, built.text);
  },
}));
