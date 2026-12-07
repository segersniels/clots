import { expect, test } from "bun:test";
import { Effect, Fiber } from "effect";
import { TestClock } from "effect/testing";

import { moveSubagentsToBackground } from "./BotSessions.ts";

test("moves each foreground subagent to the background", async () => {
  const moved: Array<string> = [];
  const query = {
    backgroundTasks: async (toolUseId?: string) => {
      moved.push(toolUseId ?? "all");

      return true;
    },
  };

  await Effect.runPromise(moveSubagentsToBackground(query, ["toolu_1", "toolu_2"]));

  expect(moved).toEqual(["toolu_1", "toolu_2"]);
});

test("stops waiting after 5 seconds when Claude does not answer", async () => {
  const query = { backgroundTasks: () => new Promise<boolean>(() => {}) };

  const finished = await Effect.runPromise(
    Effect.gen(function* () {
      const move = yield* moveSubagentsToBackground(query, ["toolu_1"]).pipe(Effect.forkChild);
      yield* TestClock.adjust("4 seconds");
      const earlyExit = move.pollUnsafe();
      yield* TestClock.adjust("1 second");
      yield* Fiber.join(move);

      return earlyExit === undefined;
    }).pipe(Effect.provide(TestClock.layer())),
  );

  expect(finished).toBe(true);
});

test("ignores a subagent that Claude cannot move", async () => {
  const query = { backgroundTasks: () => Promise.reject(new Error("background tasks disabled")) };

  await Effect.runPromise(moveSubagentsToBackground(query, ["toolu_1"]));
});
