import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AiProviderConfig, Settings } from "@/types";

/**
 * The store is the seam between the UI and the streaming bridge. These tests
 * drive it with a fake bridge, including two conversations streaming at once:
 * each chat owns its run, so deltas never leak between them.
 */

const fixture = vi.hoisted(() => ({
  settings: null as unknown as Settings,
  toast: vi.fn(),
  project: null as { name: string; path: string } | null,
}));

vi.mock("@/editor/bridge", () => ({ getActiveEditorView: () => null }));

vi.mock("@/services/backend", () => ({
  isDesktop: true,
  errorMessage: (error: unknown) => (error instanceof Error ? error.message : String(error)),
  projectSnapshot: vi.fn(async () => [
    { path: "src/lib.ts", content: "export const shared = true;" },
  ]),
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
      project: fixture.project,
      tabs: [],
      activeTabId: null,
      toast: fixture.toast,
    }),
  },
}));

import * as aiService from "@/services/ai";
import * as backendService from "@/services/backend";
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
    editor: {
      fontSize: 13,
      tabSize: 2,
      wordWrap: false,
      autosave: false,
      vimMode: false,
      minimap: true,
      formatOnSave: false,
      showOutline: true,
    },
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
    integrations: { jiraBaseUrl: "" },
    remoteProfiles: [],
    disabledPlugins: [],
    ghosttyMirrorUrl: "",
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
    runs: {},
    sendError: null,
    projectFiles: [],
    projectFilesPath: null,
    projectLoading: false,
    projectLoadError: null,
    usage: {
      session: { inputTokens: 0, outputTokens: 0, cachedTokens: 0 },
      total: { inputTokens: 0, outputTokens: 0, cachedTokens: 0 },
    },
  });
};

const runFor = (id: string | null) => (id ? useAiStore.getState().runs[id] : undefined);

beforeEach(() => {
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: storage(),
  });
  fixture.settings = makeSettings();
  fixture.project = null;
  fixture.toast.mockClear();
  startStream.mockClear();
  vi.mocked(backendService.projectSnapshot).mockReset();
  vi.mocked(backendService.projectSnapshot).mockResolvedValue([
    { path: "src/lib.ts", content: "export const shared = true;" },
  ]);
  resetStore();
});

describe("sending a message", () => {
  it("always attaches the open project snapshot", async () => {
    fixture.project = { name: "demo", path: "/demo" };
    await useAiStore.getState().send("explain the project");

    expect(useAiStore.getState().projectFilesPath).toBe("/demo");
    expect(useAiStore.getState().conversations[0].messages[0].attachments).toContainEqual(
      expect.objectContaining({ path: "src/lib.ts", kind: "project" }),
    );
  });

  it("does not send a project request without its project context", async () => {
    fixture.project = { name: "demo", path: "/demo" };
    vi.mocked(backendService.projectSnapshot).mockRejectedValueOnce(
      new Error("Cannot read project"),
    );
    await useAiStore.getState().send("explain the project");

    expect(startStream).not.toHaveBeenCalled();
    expect(useAiStore.getState().sendError).toContain("Could not load the open project context");
    expect(useAiStore.getState().sendError).toContain("Cannot read project");
  });

  it("creates a conversation and starts a stream on the selected model", async () => {
    await useAiStore.getState().send("  explain this  ");

    const state = useAiStore.getState();
    expect(state.conversations).toHaveLength(1);
    expect(state.conversations[0].title).toBe("explain this");
    expect(state.conversations[0].messages).toHaveLength(1);
    expect(state.conversations[0].model).toBe("gpt-4o-mini");
    expect(runFor(state.activeId)?.streaming).toBe(true);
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
    expect(useAiStore.getState().runs).toEqual({});
    expect(useAiStore.getState().sendError).toContain("turned off");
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

  it("ignores empty input and a second send into the same streaming chat", async () => {
    await useAiStore.getState().send("   ");
    expect(startStream).not.toHaveBeenCalled();

    await useAiStore.getState().send("first");
    await useAiStore.getState().send("second");
    expect(startStream).toHaveBeenCalledTimes(1);
  });
});

describe("concurrent chats", () => {
  it("streams two conversations at once and keeps their text apart", async () => {
    await useAiStore.getState().send("first chat");
    const firstId = useAiStore.getState().activeId as string;

    useAiStore.getState().newChat();
    await useAiStore.getState().send("second chat");
    const secondId = useAiStore.getState().activeId as string;

    expect(firstId).not.toBe(secondId);
    expect(startStream).toHaveBeenCalledTimes(2);
    expect(runFor(firstId)?.streaming).toBe(true);
    expect(runFor(secondId)?.streaming).toBe(true);

    const first = startStream.mock.calls[0][2];
    const second = startStream.mock.calls[1][2];
    first.onDelta("one");
    second.onDelta("two");
    expect(runFor(firstId)?.text).toBe("one");
    expect(runFor(secondId)?.text).toBe("two");

    first.onDone();
    expect(runFor(firstId)).toBeUndefined();
    expect(runFor(secondId)?.streaming).toBe(true);

    second.onDelta(" more");
    second.onDone();
    const state = useAiStore.getState();
    const firstChat = state.conversations.find((item) => item.id === firstId);
    const secondChat = state.conversations.find((item) => item.id === secondId);
    expect(firstChat?.messages.at(-1)?.content).toBe("one");
    expect(secondChat?.messages.at(-1)?.content).toBe("two more");
  });

  it("keeps a background chat streaming when another is opened", async () => {
    await useAiStore.getState().send("first chat");
    const firstId = useAiStore.getState().activeId as string;
    startStream.mock.calls[0][2].onDelta("partial");

    useAiStore.getState().newChat();
    await useAiStore.getState().send("second chat");
    useAiStore.getState().openChat(firstId);

    expect(runFor(firstId)?.streaming).toBe(true);
    expect(runFor(firstId)?.text).toBe("partial");
  });

  it("stops only the chat it is asked to stop", async () => {
    await useAiStore.getState().send("first chat");
    const firstId = useAiStore.getState().activeId as string;
    useAiStore.getState().newChat();
    await useAiStore.getState().send("second chat");
    const secondId = useAiStore.getState().activeId as string;

    const firstStop = vi.fn(async () => {});
    startStream.mock.calls[0][2];
    const fakeFirst = { stop: firstStop };
    void fakeFirst;

    await useAiStore.getState().stop(firstId);
    expect(runFor(firstId)?.stopped).toBe(true);
    expect(runFor(secondId)?.stopped).toBe(false);
  });
});

describe("streaming lifecycle", () => {
  it("accumulates deltas, then records usage, cost and persistence", async () => {
    await useAiStore.getState().send("hello");
    const id = useAiStore.getState().activeId as string;
    const handlers = startStream.mock.calls[0][2];

    handlers.onDelta("Hi");
    handlers.onDelta(" there");
    expect(runFor(id)?.text).toBe("Hi there");

    handlers.onUsage({ inputTokens: 1000, outputTokens: 500, cachedTokens: 0 });
    handlers.onDone();

    const state = useAiStore.getState();
    const messages = state.conversations[0].messages;
    expect(runFor(id)).toBeUndefined();
    expect(messages).toHaveLength(2);
    expect(messages[1]).toMatchObject({ role: "assistant", content: "Hi there" });
    expect(messages[1].cost).toBeCloseTo(0.0105, 8);
    expect(state.usage.session).toEqual({ inputTokens: 1000, outputTokens: 500, cachedTokens: 0 });

    const persisted = JSON.parse(localStorage.getItem("dcc.ai.chats") ?? "[]");
    expect(persisted[0].messages).toHaveLength(2);
  });

  it("keeps partial text and marks the turn stopped", async () => {
    await useAiStore.getState().send("hello");
    const id = useAiStore.getState().activeId as string;
    const handlers = startStream.mock.calls[0][2];
    handlers.onDelta("Partial answer");
    await useAiStore.getState().stop();
    handlers.onDone();

    const message = useAiStore.getState().conversations[0].messages[1];
    expect(message.stopped).toBe(true);
    expect(message.content).toBe("Partial answer");
    expect(runFor(id)).toBeUndefined();
  });

  it("surfaces a provider error and keeps the user turn", async () => {
    await useAiStore.getState().send("hello");
    const id = useAiStore.getState().activeId as string;
    startStream.mock.calls[0][2].onError("401 Unauthorized");

    const state = useAiStore.getState();
    expect(runFor(id)?.error).toBe("401 Unauthorized");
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
    expect(runFor(conversation.id)?.streaming).toBe(true);
  });

  it("reports a friendly message when the desktop bridge is missing", async () => {
    startStream.mockImplementationOnce(() => {
      throw new Error("Cannot read properties of undefined (reading 'transformCallback')");
    });
    await useAiStore.getState().send("hello");
    const id = useAiStore.getState().activeId as string;
    expect(runFor(id)?.error).toContain("desktop app");
    expect(runFor(id)?.streaming).toBe(false);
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
    expect(useAiStore.getState().runs[firstId]).toBeUndefined();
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
  it("toggles inclusion of other open tabs", () => {
    useAiStore.getState().toggleContext("openFiles");
    expect(useAiStore.getState().context.openFiles).toBe(true);
  });
});
