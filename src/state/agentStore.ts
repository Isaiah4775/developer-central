/**
 * Stage 4: the coding-agent loop.
 *
 * The loop is deliberately explicit rather than clever: route once, stream a
 * turn, validate the tool block, execute it, feed the result back, repeat until
 * the model finishes, the user stops it, or the step cap is reached. Every file
 * write waits for the user's approval and is journalled so it can be undone.
 */
import { create } from "zustand";
import {
  classifyCommand,
  clipOutput,
  parseToolTurn,
  toolTitle,
  TOOL_PROTOCOL,
  type ToolCall,
} from "@/lib/ai/tools";
import * as backend from "@/services/backend";
import * as ai from "@/services/ai";
import { describeCommand, detectCommand, runAgentCommand } from "@/services/agent";
import { applyEdit } from "@/services/edits";
import { assembleContext, DEFAULT_CONTEXT } from "@/lib/ai/context";
import { confirmDialog } from "@/state/dialogs";
import { resolveAgentProvider, useAiStore } from "@/state/aiStore";
import { useAppStore } from "@/state/store";
import type { AiProviderConfig, ChatMessage, CommandOutput } from "@/types";

export type AgentStatus =
  | "idle"
  | "routing"
  | "thinking"
  | "acting"
  | "awaiting"
  | "stopped"
  | "finished"
  | "failed";

export interface AgentStep {
  id: string;
  kind: "tool" | "summary" | "error";
  title: string;
  status: "running" | "done" | "failed" | "rejected" | "awaiting";
  output?: string;
}

export interface FileChange {
  path: string;
  /** null when the file did not exist before the run. */
  before: string | null;
  after: string;
  applied: boolean;
}

export interface AgentApproval {
  stepId: string;
  kind: "edit" | "delete";
  title: string;
  path: string;
  before: string | null;
  after?: string;
}

interface AgentState {
  enabled: boolean;
  status: AgentStatus;
  /** The chat the current run belongs to. */
  chatId: string | null;
  task: string;
  steps: AgentStep[];
  changes: FileChange[];
  narrative: string;
  error: string | null;
  provider: { label: string; model: string } | null;
  approval: AgentApproval | null;

  setEnabled: (enabled: boolean) => void;
  start: (task: string) => Promise<void>;
  reset: () => void;
  stop: () => void;
  approve: () => void;
  reject: () => void;
  undoAll: () => Promise<void>;
}

const BUSY: AgentStatus[] = ["routing", "thinking", "acting", "awaiting"];

export function isAgentBusy(status: AgentStatus): boolean {
  return BUSY.includes(status);
}

let sequence = 0;
const nextId = (prefix: string): string =>
  `${prefix}-${Date.now().toString(36)}-${(sequence += 1).toString(36)}`;

let stream: ai.ActiveStream | null = null;
let approveResolve: ((ok: boolean) => void) | null = null;
let cancelled = false;
let lastCommand: { command: string; result: CommandOutput } | null = null;

function setState(patch: Partial<AgentState>): void {
  useAgentStore.setState(patch);
}

function pushStep(step: AgentStep): void {
  useAgentStore.setState((state) => ({ steps: [...state.steps, step] }));
}

function updateStep(id: string, patch: Partial<AgentStep>): void {
  useAgentStore.setState((state) => ({
    steps: state.steps.map((step) => (step.id === id ? { ...step, ...patch } : step)),
  }));
}

function message(role: ChatMessage["role"], content: string): ChatMessage {
  return { id: nextId("msg"), role, content, createdAt: Date.now() };
}

/** Render a diff summary for the model, so it knows how much it changed. */
function lineSummary(before: string | null, after: string): string {
  const from = before === null ? 0 : before.split("\n").length;
  const to = after.split("\n").length;
  return from === 0 ? `created, ${to} lines` : `${from} → ${to} lines`;
}

function streamTurn(
  provider: AiProviderConfig,
  system: string,
  messages: ChatMessage[],
): Promise<string> {
  return new Promise((resolve, reject) => {
    let text = "";
    try {
      stream = ai.startStream(nextId("agent"), ai.payloadFor(provider, messages, system), {
        onDelta: (chunk) => {
          text += chunk;
          setState({ narrative: text });
        },
        onUsage: () => {},
        onDone: () => resolve(text),
        onError: (error) => reject(new Error(error)),
      });
    } catch (error) {
      reject(error instanceof Error ? error : new Error(String(error)));
    }
  });
}

/** Wait for the user's decision on one staged change. */
function requestApproval(request: AgentApproval): Promise<boolean> {
  setState({ approval: request, status: "awaiting" });
  return new Promise((resolve) => {
    approveResolve = resolve;
  });
}

function settleApproval(ok: boolean): void {
  const resolve = approveResolve;
  approveResolve = null;
  setState({ approval: null, status: "acting" });
  resolve?.(ok);
}

function recordChange(change: FileChange): void {
  useAgentStore.setState((state) => ({ changes: [...state.changes, change] }));
}

function startStep(call: ToolCall): AgentStep {
  const step: AgentStep = {
    id: nextId("step"),
    kind: "tool",
    title: toolTitle(call),
    status: "running",
  };
  pushStep(step);
  return step;
}

function failure(step: AgentStep, detail: string): string {
  updateStep(step.id, { status: "failed", output: detail });
  return detail;
}

async function readBefore(path: string): Promise<string | null> {
  try {
    return (await backend.readTextFile(path)).content;
  } catch {
    return null;
  }
}

async function execWrite(call: ToolCall): Promise<string> {
  const path = call.path as string;
  const content = call.content ?? "";
  const before = await readBefore(path);
  if (before === content) {
    const step = startStep(call);
    updateStep(step.id, { status: "done", output: "No change needed." });
    return `No change: ${path} already contains exactly that content.`;
  }

  const step = startStep(call);
  updateStep(step.id, { status: "awaiting" });
  const approved = await requestApproval({
    stepId: step.id,
    kind: "edit",
    title: `${before === null ? "Create" : "Edit"} ${path}`,
    path,
    before,
    after: content,
  });
  if (!approved) {
    updateStep(step.id, { status: "rejected", output: "Rejected by the user." });
    return "The user rejected this change. Do not repeat it unchanged; adapt or ask what to do differently.";
  }

  try {
    await applyEdit({ path, content }, { openAfterApply: false });
    recordChange({ path, before, after: content, applied: true });
    updateStep(step.id, {
      status: "done",
      output: `${lineSummary(before, content)} · applied`,
    });
    return `Applied ${path} (${lineSummary(before, content)}).`;
  } catch (error) {
    return failure(step, backend.errorMessage(error));
  }
}

async function execDelete(call: ToolCall): Promise<string> {
  const path = call.path as string;
  const before = await readBefore(path);
  if (before === null) {
    const step = startStep(call);
    return failure(step, `${path} does not exist.`);
  }

  const step = startStep(call);
  updateStep(step.id, { status: "awaiting" });
  const approved = await requestApproval({
    stepId: step.id,
    kind: "delete",
    title: `Delete ${path}`,
    path,
    before,
  });
  if (!approved) {
    updateStep(step.id, { status: "rejected", output: "Rejected by the user." });
    return "The user rejected the deletion.";
  }

  try {
    await backend.deleteEntry(path);
    recordChange({ path, before, after: "", applied: true });
    const open = useAppStore.getState().tabs.find((tab) => tab.path === path);
    if (open) await useAppStore.getState().closeTab(open.id);
    updateStep(step.id, { status: "done", output: "Deleted" });
    return `Deleted ${path}.`;
  } catch (error) {
    return failure(step, backend.errorMessage(error));
  }
}

async function execCommand(call: ToolCall): Promise<string> {
  const settings = useAppStore.getState().settings;
  if (!settings.ai.agent.allowCommands) {
    const step = startStep(call);
    return failure(step, "Command execution is disabled in Settings → AI providers.");
  }

  let command = call.command ?? null;
  if (!command && (call.tool === "run_tests" || call.tool === "run_build")) {
    command = await detectCommand(call.tool === "run_tests" ? "test" : "build");
  }
  if (!command) {
    const step = startStep(call);
    return failure(
      step,
      "No test or build command could be detected. Call run with an explicit command.",
    );
  }

  const step = startStep({ ...call, command });
  if (classifyCommand(command) === "confirm") {
    const approved = await confirmDialog({
      title: "Run this command?",
      message: `${command}\n\nThis command can change or delete project files.`,
      confirmLabel: "Run command",
      danger: true,
    });
    if (!approved) {
      updateStep(step.id, { status: "rejected", output: "Rejected by the user." });
      return "The user declined to run that command. Try a read-only command instead.";
    }
  }

  updateStep(step.id, { status: "running" });
  const result = await runAgentCommand(command, { approved: true });
  if (!result) {
    return failure(step, "The command did not run.");
  }
  lastCommand = { command, result };
  const summary = describeCommand(command, result);
  updateStep(step.id, {
    status: result.code === 0 ? "done" : "failed",
    output: clipOutput(summary, 4_000),
  });
  return summary;
}

async function execTool(call: ToolCall): Promise<string> {
  switch (call.tool) {
    case "read_file": {
      const step = startStep(call);
      try {
        const file = await backend.readTextFile(call.path as string);
        updateStep(step.id, {
          status: "done",
          output: `${file.lines} lines · ${file.bytes} bytes`,
        });
        return `Contents of ${file.path} (${file.lines} lines):\n${clipOutput(file.content, 10_000)}`;
      } catch (error) {
        return failure(step, backend.errorMessage(error));
      }
    }
    case "search": {
      const step = startStep(call);
      try {
        const hits = await backend.searchProject(call.query as string);
        const body =
          hits.length === 0
            ? "No matches."
            : hits.map((hit) => `${hit.path}:${hit.line}: ${hit.text}`).join("\n");
        updateStep(step.id, { status: "done", output: `${hits.length} match(es)` });
        return clipOutput(body);
      } catch (error) {
        return failure(step, backend.errorMessage(error));
      }
    }
    case "list_dir": {
      const step = startStep(call);
      try {
        const path = call.path && call.path !== "." ? call.path : undefined;
        const entries = await backend.listDirectory(path);
        const body = entries
          .map((entry) => `${entry.isDir ? `${entry.name}/` : entry.name}`)
          .join("\n");
        updateStep(step.id, { status: "done", output: `${entries.length} entries` });
        return clipOutput(body);
      } catch (error) {
        return failure(step, backend.errorMessage(error));
      }
    }
    case "write_file":
      return execWrite(call);
    case "delete_file":
      return execDelete(call);
    case "run":
    case "run_tests":
    case "run_build":
      return execCommand(call);
    case "inspect_errors": {
      const step = startStep(call);
      if (!lastCommand) {
        updateStep(step.id, { status: "done", output: "No command has run yet." });
        return "No command has run yet, so there is nothing to inspect. Run a build or test first.";
      }
      const body = describeCommand(lastCommand.command, lastCommand.result);
      updateStep(step.id, {
        status: lastCommand.result.code === 0 ? "done" : "failed",
        output: clipOutput(body, 4_000),
      });
      return body;
    }
    case "finish":
      return call.summary ?? "Finished.";
  }
}

export const useAgentStore = create<AgentState>((set, get) => ({
  enabled: false,
  status: "idle",
  chatId: null,
  task: "",
  steps: [],
  changes: [],
  narrative: "",
  error: null,
  provider: null,
  approval: null,

  setEnabled(enabled) {
    set({ enabled });
  },

  /**
   * Clear the run's card. The undo journal survives so its files stay one click
   * from restored after the summary is gone.
   */
  reset() {
    cancelled = true;
    void stream?.stop();
    stream = null;
    if (approveResolve) settleApproval(false);
    lastCommand = null;
    set({
      status: "idle",
      chatId: null,
      task: "",
      steps: [],
      narrative: "",
      error: null,
      provider: null,
      approval: null,
    });
  },

  async start(task) {
    const trimmed = task.trim();
    if (!trimmed || isAgentBusy(get().status)) return;

    const settings = useAppStore.getState().settings;
    const app = useAppStore.getState();
    if (!backend.isDesktop) {
      set({ status: "failed", error: "The agent runs inside the desktop app." });
      return;
    }
    if (!app.project) {
      set({ status: "failed", error: "Open a project folder before starting the agent." });
      return;
    }
    if (!settings.ai.enabled) {
      set({ status: "failed", error: "Enable the AI assistant in Settings → AI providers." });
      return;
    }

    cancelled = false;
    lastCommand = null;
    set({
      status: "routing",
      chatId: useAiStore.getState().activeId,
      task: trimmed,
      steps: [],
      changes: [],
      narrative: "",
      error: null,
      provider: null,
      approval: null,
    });

    const provider = resolveAgentProvider();
    if (!provider) {
      set({ status: "failed", error: "Add and enable a provider in Settings → AI providers." });
      return;
    }

    const projectPath = app.project.path;
    await useAiStore.getState().loadProjectFiles();
    const currentApp = useAppStore.getState();
    if (currentApp.project?.path !== projectPath) {
      set({ status: "failed", error: "The open project changed before the agent could start." });
      return;
    }
    const activeTab = currentApp.tabs.find((tab) => tab.id === currentApp.activeTabId) ?? null;
    const projectContext = assembleContext(
      { ...DEFAULT_CONTEXT, openFiles: true, query: trimmed },
      currentApp.tabs,
      activeTab,
      useAiStore.getState().projectFiles,
    );

    set({
      status: "thinking",
      provider: { label: provider.label, model: provider.model },
    });

    const projectContextPrompt = [
      "The open project is always in scope. Use the supplied project context and inspect additional files with search, list_dir, and read_file as needed.",
      projectContext.truncated ? "The supplied context is truncated; use project tools to inspect omitted files." : "",
      useAiStore.getState().projectLoadError
        ? `The project snapshot could not be loaded: ${useAiStore.getState().projectLoadError}. Inspect files with project tools.`
        : "",
      projectContext.text,
    ]
      .filter(Boolean)
      .join("\n\n");
    const system = [settings.ai.systemPrompt.trim(), projectContextPrompt, TOOL_PROTOCOL]
      .filter(Boolean)
      .join("\n\n");
    const messages: ChatMessage[] = [message("user", trimmed)];
    const maxSteps = Math.max(1, Math.min(40, settings.ai.agent.maxSteps || 12));

    for (let turn = 0; turn < maxSteps; turn += 1) {
      if (cancelled) {
        set({ status: "stopped" });
        return;
      }
      set({ status: "thinking", narrative: "" });

      let reply: string;
      try {
        reply = await streamTurn(provider, system, messages);
      } catch (error) {
        if (cancelled) set({ status: "stopped" });
        else set({ status: "failed", error: backend.errorMessage(error) });
        return;
      }
      if (cancelled) {
        set({ status: "stopped" });
        return;
      }

      const parsed = parseToolTurn(reply);
      if (parsed.errors.length > 0) {
        pushStep({
          id: nextId("step"),
          kind: "error",
          title: "Tool call rejected",
          status: "failed",
          output: parsed.errors.join("\n"),
        });
        messages.push(message("assistant", reply));
        messages.push(
          message("user", `TOOL ERRORS — fix the call and continue:\n${parsed.errors.join("\n")}`),
        );
        continue;
      }

      if (parsed.calls.length === 0) {
        pushStep({
          id: nextId("step"),
          kind: "summary",
          title: "Finished",
          status: "done",
          output: clipOutput(reply.trim(), 2_000),
        });
        set({ status: "finished" });
        return;
      }

      messages.push(message("assistant", reply));
      for (const call of parsed.calls) {
        if (cancelled) {
          set({ status: "stopped" });
          return;
        }
        if (call.tool === "finish") {
          pushStep({
            id: nextId("step"),
            kind: "summary",
            title: "Finished",
            status: "done",
            output: call.summary ?? "The agent finished.",
          });
          set({ status: "finished" });
          return;
        }
        set({ status: "acting" });
        const result = await execTool(call);
        messages.push(
          message("user", `TOOL RESULT (${call.tool}):\n${clipOutput(result)}`),
        );
      }
    }

    pushStep({
      id: nextId("step"),
      kind: "error",
      title: "Step limit reached",
      status: "failed",
      output: `Stopped after ${maxSteps} turns. Start a new task or raise the limit in Settings.`,
    });
    set({ status: "finished" });
  },

  stop() {
    cancelled = true;
    void stream?.stop();
    if (approveResolve) settleApproval(false);
    set({ status: "stopped" });
  },

  approve() {
    if (approveResolve) settleApproval(true);
  },

  reject() {
    if (approveResolve) settleApproval(false);
  },

  async undoAll() {
    const changes = get().changes.filter((change) => change.applied);
    if (changes.length === 0) return;
    const ok = await confirmDialog({
      title: "Undo agent changes",
      message: `Restore ${changes.length} file(s) to their state before this run? Files the agent created are deleted.`,
      confirmLabel: "Undo changes",
      danger: true,
    });
    if (!ok) return;

    const failed: string[] = [];
    for (const change of [...changes].reverse()) {
      try {
        if (change.before === null) {
          await backend.deleteEntry(change.path);
        } else {
          await applyEdit(
            { path: change.path, content: change.before },
            { openAfterApply: false },
          );
        }
      } catch (error) {
        failed.push(`${change.path}: ${backend.errorMessage(error)}`);
      }
    }

    set({
      changes: get().changes.map((change) =>
        changes.some((item) => item.path === change.path && item.applied)
          ? { ...change, applied: false }
          : change,
      ),
    });
    // Only a visible card has a step list to append to; a dismissed run just
    // reports through the toast below.
    if (get().task) {
      pushStep({
        id: nextId("step"),
        kind: failed.length > 0 ? "error" : "summary",
        title: failed.length > 0 ? "Undo incomplete" : "Changes undone",
        status: failed.length > 0 ? "failed" : "done",
        output: failed.length > 0 ? failed.join("\n") : `${changes.length} file(s) restored.`,
      });
    }
    useAppStore
      .getState()
      .toast(
        failed.length > 0 ? "error" : "success",
        failed.length > 0 ? "Some files could not be restored." : "Agent changes undone.",
      );
  },
}));
