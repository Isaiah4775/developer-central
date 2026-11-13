import { beforeEach, describe, expect, it } from "vitest";
import { useAgentStore } from "@/state/agentStore";

/** The finished surface must be clearable; nothing else resets it today. */
describe("agent run lifecycle", () => {
  beforeEach(() => {
    useAgentStore.setState({
      status: "finished",
      task: "Rename the greeting constant",
      steps: [{ id: "step-1", kind: "summary", title: "Renamed", status: "done" }],
      changes: [{ path: "src/greeting.ts", before: "a", after: "b", applied: true }],
      narrative: "done",
      error: "provider hiccup",
      provider: { label: "OpenAI", model: "gpt-4o-mini" },
      approval: null,
    });
  });

  it("clears everything a finished run leaves behind", () => {
    useAgentStore.getState().reset();
    const state = useAgentStore.getState();
    expect(state.status).toBe("idle");
    expect(state.task).toBe("");
    expect(state.steps).toEqual([]);
    expect(state.changes).toEqual([]);
    expect(state.narrative).toBe("");
    expect(state.error).toBeNull();
    expect(state.provider).toBeNull();
    expect(state.approval).toBeNull();
  });

  it("keeps the agent toggle when the surface is dismissed", () => {
    useAgentStore.setState({ enabled: true });
    useAgentStore.getState().reset();
    expect(useAgentStore.getState().enabled).toBe(true);
  });
});
