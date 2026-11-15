import { beforeEach, describe, expect, it } from "vitest";
import { useAgentStore } from "@/state/agentStore";

const change = { path: "src/greeting.ts", before: "a", after: "b", applied: true };

/** The finished surface must be clearable, and its files must stay undoable. */
describe("agent run lifecycle", () => {
  beforeEach(() => {
    useAgentStore.setState({
      status: "finished",
      chatId: "chat-1",
      task: "Rename the greeting constant",
      steps: [{ id: "step-1", kind: "summary", title: "Renamed", status: "done" }],
      changes: [change],
      narrative: "done",
      error: "provider hiccup",
      provider: { label: "OpenAI", model: "gpt-4o-mini" },
      approval: null,
    });
  });

  it("clears the card but keeps the undo journal", () => {
    useAgentStore.getState().reset();
    const state = useAgentStore.getState();
    expect(state.status).toBe("idle");
    expect(state.chatId).toBeNull();
    expect(state.task).toBe("");
    expect(state.steps).toEqual([]);
    expect(state.narrative).toBe("");
    expect(state.error).toBeNull();
    expect(state.provider).toBeNull();
    expect(state.approval).toBeNull();
    expect(state.changes).toEqual([change]);
    expect(state.changes.filter((item) => item.applied)).toHaveLength(1);
  });

  it("keeps the agent toggle when the card is dismissed", () => {
    useAgentStore.setState({ enabled: true });
    useAgentStore.getState().reset();
    expect(useAgentStore.getState().enabled).toBe(true);
  });
});
