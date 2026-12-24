import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { expect, test } from "bun:test";

import { continuationPrompt, endsTurn } from "./UnfinishedWork.ts";

test("the note names only what the restart cut off", () => {
  const turnOnly = continuationPrompt({ turn: true, tasks: [], wakeUps: [] }, ["> Yes"]);
  expect(turnOnly).toContain("Continue that work now.");
  expect(turnOnly).toContain("> Yes");
  expect(turnOnly).not.toContain("background work");
  expect(turnOnly).not.toContain("wake-ups");

  const waiting = continuationPrompt(
    { turn: false, tasks: ["shell: Watch\n the build"], wakeUps: ["5 9 * * *: Check the deploy"] },
    [],
  );
  expect(waiting).not.toContain("cut your turn off");
  expect(waiting).toContain("\n- shell: Watch the build");
  expect(waiting).toContain("\n- 5 9 * * *: Check the deploy");
});

test("the note stays short with a long list", () => {
  const tasks = Array.from({ length: 12 }, (_, index) => `shell: ${index}`);
  const note = continuationPrompt({ turn: false, tasks, wakeUps: [] }, []);

  expect(note).toContain("- shell: 9\n- and 2 more");
});

test("only a finished reply ends a turn", () => {
  const entry = (type: string, stopReason: string) =>
    ({ type, message: { stop_reason: stopReason } }) as unknown as SDKMessage;

  expect(endsTurn(entry("assistant", "end_turn"))).toBe(true);
  expect(endsTurn(entry("assistant", "tool_use"))).toBe(false);
  expect(endsTurn(undefined)).toBe(false);
});
