import { Effect } from "effect";

/** How long the processes get to exit after SIGTERM before they get SIGKILL. */
const KILL_AFTER = "5 seconds";

/**
 * Lists a process and all of its descendants. `ps` works the same on Linux and macOS. A child
 * whose parent exits moves to init, so the list comes before any signal.
 */
export const treeOf = (rootPid: number) =>
  Effect.promise(async () => {
    const table = await Bun.$`ps -A -o pid= -o ppid=`.quiet().text();
    const childrenOf = new Map<number, number[]>();
    for (const line of table.trim().split("\n")) {
      const [pid, parent] = line.trim().split(/\s+/).map(Number);
      childrenOf.set(parent!, [...(childrenOf.get(parent!) ?? []), pid!]);
    }

    const tree = [rootPid];
    for (let index = 0; index < tree.length; index += 1) {
      tree.push(...(childrenOf.get(tree[index]!) ?? []));
    }

    return tree;
  });

/** Sends a signal to each process. A process that already exited is not an error. */
const signalEach = (pids: ReadonlyArray<number>, signal: NodeJS.Signals) => {
  for (const pid of pids) {
    try {
      process.kill(pid, signal);
    } catch {}
  }
};

/** Checks whether a process still runs. Signal 0 only tests that the process exists. */
export const isAlive = (pid: number) => {
  try {
    process.kill(pid, 0);

    return true;
  } catch {
    return false;
  }
};

/**
 * Stops processes: SIGTERM first, then SIGKILL for each one that still runs after a short wait. A
 * stuck Claude process or one of its tools can ignore SIGTERM.
 */
export const killProcesses = (pids: ReadonlyArray<number>) =>
  Effect.gen(function* () {
    signalEach(pids, "SIGTERM");
    yield* Effect.sleep(KILL_AFTER);
    signalEach(pids.filter(isAlive), "SIGKILL");
  });
