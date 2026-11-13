import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AiProviderConfig, Settings } from "@/types";

/**
 * The store is the seam between the UI and the streaming bridge, so these tests
 * drive it with a fake bridge: send, stream, finish, stop, retry. There is no
 * router: the provider in settings is exactly the one that is used.
 */

const fixture = vi.hoisted(() => ({
  settings: null as unknown as Settings,
  toast: vi.fn(),
}));

vi.mock("@/editor/bridge", () => ({ getActiveEditorView: () => null }));

vi.mock("@/services/backend", () => ({
  isDesktop: true,
  errorMessage: (error: unknown) => (error instanceof Error ? error.message : String(error)),
  projectSnapshot: vi.fn(async () => []),
}));

vi.mock("@/services/ai", () => ({
  startStream: vi.fn(() => ({ stop: vi.fn(async () => {}) })),
  payloadFor: vi.fn((provider: AiProviderConfig, messages: unknown[], system: string) => ({
    providerId: provider.id,
    system,
    messageCount: messages.length,
  })),
}));

vi.mock("@/state/store", () => ({
  useAppStore: {
    getState: () => ({
      settings: fixture.settings,
      tabs: [],
      activeTabId: null,
      toast: fixture.toast,
    }),
  },
}));

import * as aiService from "@/services/ai";
import { useAiStore } from "./aiStore";

const provider = (patch: Partial<AiProviderConfig> = {}): AiProviderConfig => ({
  id: "openai",
  kind: "openai",
  label: "OpenAI",
  baseUrl: "https://api.openai.com/v1",
  model: "gpt-4o-mini",
  contextWindow: 128_000,
  inputPrice: 3,
  outputPrice: 15,
  enabled: true,
  temperature: 0.2,
  maxTokens: 2048,
  ...patch,
});

function makeSettings(patch: Partial<Settings["ai"]> = {}): Settings {
  return {
    theme: "dark",
    accent: "indigo",
    confirmDestructive: true,
    editor: { fontSize: 13, tabSize: 2, wordWrap: false, autosave: false },
    terminal: { fontSize: 12, shell: "zsh" },
    ai: {
      enabled: true,
      activeProvider: "openai",
      systemPrompt: "",
      allowEdits: true,
      apiKey: "",
      agent: { maxSteps: 12, allowCommands: true },
      providers: [provider(), provider({ id: "anthropic", label: "Anthropic", enabled: false })],
      ...patch,
    },
    recentProjects: [],
  };
}

const storage = () => {
  const memory = new Map<string, string>();
  return {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => {
      memory.set(key, value);
    },
    removeItem: (key: string) => {
      memory.delete(key);
    },
    clear: () => memory.clear(),
    key: () => null,
    get length() {
      return memory.size;
    },
  };
};

const startStream = vi.mocked(aiService.startStream);

const resetStore = (): void => {
  useAiStore.setState({
    conversations: [],
    activeId: null,
    streaming: false,
    streamText: "",
    streamError: null,
    pendingUsage: null,
    stopRequested: false,
    projectFiles: [],
    projectLoading: false,
    usage: {
      session: { inputTokens: 0, outputTokens: 0, cachedTokens: 0 },
      total: { inputTokens: 0, outputTokens: 0, cachedTokens: 0 },
    },
  });
};

beforeEach(() => {
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: storage(),
  });
  fixture.settings = makeSettings();
  fixture.toast.mockClear();
  startStream.mockClear();
  resetStore();
});

describe("sending a message", () => {
  it("creates a conversation and starts a stream on the selected model", async () => {
    await useAiStore.getState().send("  explain this  ");

    const state = useAiStore.getState();
    expect(state.conversations).toHaveLength(1);
    expect(state.conversations[0].title).toBe("explain this");
    expect(state.conversations[0].messages).toHaveLength(1);
    expect(state.conversations[0].messages[0].content).toBe("explain this");
    expect(state.conversations[0].model).toBe("gpt-4o-mini");
    expect(state.streaming).toBe(true);
    expect(startStream).toHaveBeenCalledTimes(1);

    const [requestId, payload] = startStream.mock.calls[0];
    expect(typeof requestId).toBe("string");
    expect(payload).toMatchObject({ providerId: "openai", messageCount: 1 });
  });

  it("includes the edit protocol in the system prompt when edits are allowed", async () => {
    await useAiStore.getState().send("change the title");
    const system = (startStream.mock.calls[0][1] as { system: string }).system;
    expect(system).toContain("```edit path=");
  });

  it("omits the edit protocol when edits are disabled", async () => {
    fixture.settings = makeSettings({ allowEdits: false });
    await useAiStore.getState().send("say hi");
    const system = (startStream.mock.calls[0][1] as { system: string }).system;
    expect(system).not.toContain("```edit path=");
  });

  it("refuses while the assistant is disabled", async () => {
    fixture.settings = makeSettings({ enabled: false });
    await useAiStore.getState().send("hello");

    expect(startStream).not.toHaveBeenCalled();
    expect(useAiStore.getState().streamError).toContain("turned off");
    expect(useAiStore.getState().streaming).toBe(false);
  });

  it("uses exactly the model the user picked", async () => {
    fixture.settings = makeSettings({
      activeProvider: "anthropic",
      providers: [
        provider(),
        provider({
          id: "anthropic",
          label: "Anthropic",
          model: "claude-sonnet-4-5",
          enabled: true,
        }),
      ],
    });

    await useAiStore.getState().send("explain this function");

    expect(startStream).toHaveBeenCalledTimes(1);
    expect(startStream.mock.calls[0][1]).toMatchObject({ providerId: "anthropic" });
    expect(useAiStore.getState().conversations[0].model).toBe("claude-sonnet-4-5");
  });

  it("falls back to the first enabled provider when the pick is disabled", async () => {
    fixture.settings = makeSettings({
      activeProvider: "anthropic",
      providers: [provider({ enabled: true }), provider({ id: "anthropic", enabled: false })],
    });
    await useAiStore.getState().send("hello");
    expect(startStream.mock.calls[0][1]).toMatchObject({ providerId: "openai" });
  });

  it("ignores empty input and ignores a second send while streaming", async () => {
    await useAiStore.getState().send("   ");
    expect(startStream).not.toHaveBeenCalled();

    await useAiStore.getState().send("first");
    await useAiStore.getState().send("second");
    expect(startStream).toHaveBeenCalledTimes(1);
  });
});

describe("streaming lifecycle", () => {
  it("accumulates deltas, then records usage, cost and persistence", async () => {
    await useAiStore.getState().send("hello");
    const handlers = startStream.mock.calls[0][2];

    handlers.onDelta("Hi");
    handlers.onDelta(" there");
    expect(useAiStore.getState().streamText).toBe("Hi there");

    handlers.onUsage({ inputTokens: 1000, outputTokens: 500, cachedTokens: 0 });
    handlers.onDone();

    const state = useAiStore.getState();
    const messages = state.conversations[0].messages;
    expect(state.streaming).toBe(false);
    expect(state.streamText).toBe("");
    expect(messages).toHaveLength(2);
    expect(messages[1]).toMatchObject({ role: "assistant", content: "Hi there" });
    expect(messages[1].cost).toBeCloseTo(0.0105, 8);
    expect(state.usage.session).toEqual({ inputTokens: 1000, outputTokens: 500, cachedTokens: 0 });
    expect(state.usage.total.inputTokens).toBe(1000);

    const persisted = JSON.parse(localStorage.getItem("dcc.ai.chats") ?? "[]");
    expect(persisted[0].messages).toHaveLength(2);
  });

  it("keeps partial text and marks the turn stopped", async () => {
    await useAiStore.getState().send("hello");
    const handlers = startStream.mock.calls[0][2];
    handlers.onDelta("Partial answer");
    await useAiStore.getState().stop();
    handlers.onDone();

    const message = useAiStore.getState().conversations[0].messages[1];
    expect(message.stopped).toBe(true);
    expect(message.content).toBe("Partial answer");
  });

  it("surfaces a provider error and keeps the user turn", async () => {
    await useAiStore.getState().send("hello");
    const handlers = startStream.mock.calls[0][2];
    handlers.onError("401 Unauthorized");

    const state = useAiStore.getState();
    expect(state.streaming).toBe(false);
    expect(state.streamError).toBe("401 Unauthorized");
    const [, assistant] = state.conversations[0].messages;
    expect(assistant.error).toBe("401 Unauthorized");
  });

  it("retries by dropping the failed reply and streaming again", async () => {
    await useAiStore.getState().send("hello");
    startStream.mock.calls[0][2].onError("network down");

    await useAiStore.getState().retry();

    expect(startStream).toHaveBeenCalledTimes(2);
    const conversation = useAiStore.getState().conversations[0];
    expect(conversation.messages).toHaveLength(1);
    expect(conversation.messages[0].role).toBe("user");
    expect(useAiStore.getState().streamError).toBeNull();
    expect(useAiStore.getState().streaming).toBe(true);
  });

  it("reports a friendly message when the desktop bridge is missing", async () => {
    startStream.mockImplementationOnce(() => {
      throw new Error("Cannot read properties of undefined (reading 'transformCallback')");
    });
    await useAiStore.getState().send("hello");
    expect(useAiStore.getState().streamError).toContain("desktop app");
    expect(useAiStore.getState().streaming).toBe(false);
  });
});

describe("conversations", () => {
  it("keeps history and can delete a conversation", async () => {
    await useAiStore.getState().send("first chat");
    startStream.mock.calls[0][2].onDone();
    useAiStore.getState().newChat();
    await useAiStore.getState().send("second chat");
    startStream.mock.calls[1][2].onDone();

    const state = useAiStore.getState();
    expect(state.conversations).toHaveLength(2);

    const firstId = state.conversations[1].id;
    useAiStore.getState().deleteChat(firstId);
    expect(useAiStore.getState().conversations).toHaveLength(1);
    expect(JSON.parse(localStorage.getItem("dcc.ai.chats") ?? "[]")).toHaveLength(1);
  });

  it("restores persisted conversations on bootstrap", () => {
    localStorage.setItem(
      "dcc.ai.chats",
      JSON.stringify([
        {
          id: "chat-1",
          title: "Saved",
          createdAt: 1,
          updatedAt: 1,
          providerId: "openai",
          model: "gpt-4o-mini",
          messages: [],
        },
      ]),
    );

    useAiStore.getState().bootstrap();
    expect(useAiStore.getState().conversations[0].title).toBe("Saved");
    expect(useAiStore.getState().activeId).toBe("chat-1");
  });
});

describe("context toggles", () => {
  it("flips each source independently", () => {
    const before = useAiStore.getState().context;
    useAiStore.getState().toggleContext("openFiles");
    expect(useAiStore.getState().context.openFiles).toBe(!before.openFiles);
    expect(useAiStore.getState().context.activeFile).toBe(before.activeFile);
  });
});
