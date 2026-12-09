// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { AgentActivity } from "./AgentActivity";
import { useAgentStore } from "@/state/agentStore";

afterEach(() => {
  cleanup();
  useAgentStore.getState().reset();
});

describe("AgentActivity", () => {
  it("renders progress notes as Markdown after the run finishes", () => {
    useAgentStore.setState({
      status: "finished",
      task: "Inspect the project",
      narrative: "**Checked the project.**\n\n- Found the relevant component",
    });

    const { container } = render(<AgentActivity />);

    expect(screen.getByLabelText("Agent progress")).toBeTruthy();
    expect(container.querySelector(".agent__narrative strong")?.textContent).toBe(
      "Checked the project.",
    );
    expect(container.querySelector(".agent__narrative ul li")?.textContent).toBe(
      "Found the relevant component",
    );
  });
});
