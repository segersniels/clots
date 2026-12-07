import { expect, test } from "bun:test";
import { Effect } from "effect";

import { isAlive, killProcesses, treeOf } from "./ProcessTree.ts";

test("finds a process and its child, and kills both, also when both ignore SIGTERM", async () => {
  // An ignored signal stays ignored in the child, so neither process ends on SIGTERM.
  const shell = Bun.spawn(["sh", "-c", 'trap "" TERM; sleep 60 & echo $!; wait'], {
    stdout: "pipe",
  });
  const { value } = await shell.stdout.getReader().read();
  const childPid = Number(new TextDecoder().decode(value));

  const tree = await Effect.runPromise(treeOf(shell.pid));
  expect(tree).toEqual([shell.pid, childPid]);

  await Effect.runPromise(killProcesses(tree));
  await shell.exited;

  // The child moves to init when the shell ends, so it can take a moment to go.
  await Bun.sleep(100);
  expect(isAlive(childPid)).toBe(false);
}, 10_000);
