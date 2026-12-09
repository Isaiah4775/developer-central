/**
 * AI workspace state: conversations, context, usage and one stream per chat.
 *
 * Each conversation owns its run, so several chats can stream at the same time:
 * deltas are routed by conversation rather than by whichever chat happens to be
 * on screen. Switching chats never interrupts a reply.
 */
import { create } from "zustand";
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

/** Live state for one conversation's in-flight reply. */
export interface ChatRun {
  streaming: boolean;
  text: string;
  error: string | null;
  stopped: boolean;
  usage: AiUsage | null;
}

const EMPTY_RUN: ChatRun = {
  streaming: false,
  text: "",
  error: null,
  stopped: false,
  usage: null,
};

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
  projectFilesPath: string | null;
  projectLoading: boolean;
  projectLoadError: string | null;

  /** Keyed by conversation id; absent when a chat is idle. */
  runs: Record<string, ChatRun>;
  /** Why the last send could not start, if it could not. */
  sendError: string | null;
  usage: UsageTotals;

  bootstrap: () => void;
  newChat: () => void;
  openChat: (id: string) => void;
  deleteChat: (id: string) => void;
  toggleContext: (key: "openFiles") => void;
  loadProjectFiles: () => Promise<void>;
  send: (text: string) => Promise<void>;
  stop: (conversationId?: string) => Promise<void>;
  retry: (conversationId?: string) => Promise<void>;
}

/** Every in-flight stream, keyed by conversation id. */
const streams = new Map<string, ai.ActiveStream>();
let projectFilesRequest: { projectPath: string; promise: Promise<void> } | null = null;

function systemPromptFor(contextText: string): string {
  const settings = useAppStore.getState().settings;
  const base = settings.ai.systemPrompt.trim();
  const parts = [
    base,
    "You are the coding assistant inside a desktop developer command center. Prefer precise, runnable code and keep explanations short.",
  ].filter(Boolean);
  // The edit protocol is what makes edit proposals parseable; only offer it
  // when the user has allowed the assistant to propose file changes.
  if (settings.ai.allowEdits !== false) parts.push(EDIT_PROTOCOL);
  if (contextText) {
    parts.push(`The open project context is available here:\n\n${contextText}`);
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

export function isChatStreaming(runs: Record<string, ChatRun>, id: string | null): boolean {
  return Boolean(id && runs[id]?.streaming);
}

function patchRun(id: string, patch: Partial<ChatRun>): void {
  useAiStore.setState((state) => ({
    runs: {
      ...state.runs,
      [id]: { ...(state.runs[id] ?? EMPTY_RUN), ...patch },
    },
  }));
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
    patchRun(conversationId, {
      streaming: false,
      error: "The AI assistant is turned off. Enable it in Settings → AI providers.",
    });
    return;
  }

  const requestId = nextId("req");
  patchRun(conversationId, { ...EMPTY_RUN, streaming: true });

  if (!backend.isDesktop) {
    patchRun(conversationId, { streaming: false, error: BRIDGE_MISSING });
    return;
  }

  try {
    const stream = ai.startStream(
      requestId,
      ai.payloadFor(provider, conversation.messages, systemPromptFor(contextText)),
      {
        onDelta: (chunk) =>
          useAiStore.setState((state) => {
            const current = state.runs[conversationId] ?? EMPTY_RUN;
            return {
              runs: {
                ...state.runs,
                [conversationId]: { ...current, text: current.text + chunk },
              },
            };
          }),
        onUsage: (usage) => patchRun(conversationId, { usage }),
        onDone: () => finalizeTurn(conversationId, provider, null),
        onError: (message) =>
          finalizeTurn(conversationId, provider, friendlyStreamError(message)),
      },
    );
    streams.set(conversationId, stream);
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
  const run = state.runs[conversationId] ?? EMPTY_RUN;
  const usage = run.usage;
  const stopped = run.stopped && !error;

  const message: ChatMessage = {
    id: nextId("msg"),
    role: "assistant",
    content: run.text,
    createdAt: Date.now(),
    usage: usage ?? undefined,
    cost: usage ? costOf(usage, provider) : undefined,
    error: error ?? undefined,
    stopped: stopped || undefined,
  };

  const conversations = state.conversations.map((item) =>
    item.id === conversationId
      ? {
          ...item,
          updatedAt: Date.now(),
          messages: [...item.messages, message].slice(-MAX_MESSAGES),
        }
      : item,
  );

  const usageTotals: UsageTotals = usage
    ? {
        session: addUsage(state.usage.session, usage),
        total: addUsage(state.usage.total, usage),
      }
    : state.usage;

  const runs = { ...state.runs };
  if (error) {
    // Keep the failure attached to its chat so it stays visible and retryable.
    runs[conversationId] = { ...EMPTY_RUN, error };
  } else {
    delete runs[conversationId];
  }
  streams.delete(conversationId);

  writeJson(CHATS_KEY, conversations.slice(0, MAX_CHATS));
  writeJson(USAGE_KEY, usageTotals);

  useAiStore.setState({
    conversations,
    usage: usageTotals,
    runs,
  });
}

export const useAiStore = create<AiChatState>((set, get) => ({
  conversations: [],
  activeId: null,
  context: DEFAULT_CONTEXT,
  projectFiles: [],
  projectFilesPath: null,
  projectLoading: false,
  projectLoadError: null,

  runs: {},
  sendError: null,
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
    set({ activeId: null });
  },

  openChat(id) {
    set({ activeId: id });
  },

  deleteChat(id) {
    const stream = streams.get(id);
    streams.delete(id);
    void stream?.stop();

    const conversations = get().conversations.filter((item) => item.id !== id);
    const runs = { ...get().runs };
    delete runs[id];
    writeJson(CHATS_KEY, conversations);
    set({
      conversations,
      runs,
      activeId: get().activeId === id ? (conversations[0]?.id ?? null) : get().activeId,
    });
  },

  toggleContext(key) {
    const context = { ...get().context, [key]: !get().context[key] };
    set({ context });
  },

  async loadProjectFiles() {
    if (!backend.isDesktop) return;
    const projectPath = useAppStore.getState().project?.path ?? "";
    if (projectFilesRequest?.projectPath === projectPath) {
      await projectFilesRequest.promise;
      return;
    }
    set({
      projectLoading: true,
      projectFiles: [],
      projectFilesPath: projectPath,
      projectLoadError: null,
    });
    const request = { projectPath, promise: Promise.resolve() };
    projectFilesRequest = request;
    request.promise = (async () => {
      try {
        const files = await backend.projectSnapshot();
        if ((useAppStore.getState().project?.path ?? "") === projectPath) {
          set({ projectFiles: files, projectFilesPath: projectPath, projectLoadError: null });
        }
      } catch (error) {
        if ((useAppStore.getState().project?.path ?? "") === projectPath) {
          set({
            projectFiles: [],
            projectFilesPath: projectPath,
            projectLoadError: backend.errorMessage(error),
          });
        }
      } finally {
        if (projectFilesRequest === request) {
          projectFilesRequest = null;
          set({ projectLoading: false });
        }
      }
    })();
    await request.promise;
  },

  async send(text) {
    const content = text.trim();
    if (!content) return;

    // Only the chat being typed into must be idle; other chats may keep running.
    const activeId = get().activeId;
    if (isChatStreaming(get().runs, activeId)) return;

    const settings = useAppStore.getState().settings;
    if (!settings.ai.enabled) {
      set({
        sendError: "The AI assistant is turned off. Enable it in Settings → AI providers.",
      });
      return;
    }
    const provider = resolveProvider(settings.ai.providers, settings.ai.activeProvider);
    if (!provider) {
      set({ sendError: "Add and enable a provider in Settings → AI providers." });
      return;
    }

    let app = useAppStore.getState();
    if (app.project && (get().projectLoading || get().projectFilesPath !== app.project.path)) {
      await get().loadProjectFiles();
      app = useAppStore.getState();
    }
    if (app.project && get().projectLoadError) {
      set({ sendError: `Could not load the open project context: ${get().projectLoadError}` });
      return;
    }
    const activeTab = app.tabs.find((item) => item.id === app.activeTabId) ?? null;
    const built = assembleContext(
      { ...get().context, query: content },
      app.tabs,
      activeTab,
      app.project ? get().projectFiles : [],
    );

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

    set({ sendError: null });
    startTurn(conversationId, provider, built.text);
  },

  async stop(conversationId) {
    const id = conversationId ?? get().activeId;
    if (!isChatStreaming(get().runs, id)) return;
    patchRun(id as string, { stopped: true });
    await streams.get(id as string)?.stop();
  },

  async retry(conversationId) {
    const state = get();
    const id = conversationId ?? state.activeId;
    if (!id || isChatStreaming(state.runs, id)) return;

    const conversation = state.conversations.find((item) => item.id === id);
    if (!conversation) return;

    const settings = useAppStore.getState().settings;
    const provider = resolveProvider(settings.ai.providers, settings.ai.activeProvider);
    if (!provider) {
      set({ sendError: "Add and enable a provider in Settings → AI providers." });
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
    });

    const app = useAppStore.getState();
    const activeTab = app.tabs.find((item) => item.id === app.activeTabId) ?? null;
    const lastUser = [...messages].reverse().find((item) => item.role === "user");
    const built = assembleContext(
      { ...get().context, query: lastUser?.content ?? null },
      app.tabs,
      activeTab,
      get().projectFiles,
    );
    startTurn(conversation.id, provider, built.text);
  },
}));
