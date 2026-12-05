import type { RemoteAccess } from "@clots/contracts";
import { Context, Effect, Layer } from "effect";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

import { ClotsConfig } from "../config.ts";
import { runtimePaths } from "../paths.ts";

/** The sidecar binary that the build makes from `apps/sidecar`. */
const SIDECAR_BINARY = runtimePaths.sidecar;

/** How long `stopPreviousSidecar` waits for an old sidecar to exit cleanly before sending SIGKILL. */
const STOP_WAIT_MS = 2_000;

/** How often the server checks `status.json` while the sidecar is running. */
const STATUS_POLL_MS = 500;

/** Base and maximum backoff delays before restarting a crashed sidecar. */
const RESTART_BASE_DELAY_MS = 2_000;
const RESTART_MAX_DELAY_MS = 30_000;

/** What the sidecar reports in `status.json`. The Go struct in `apps/sidecar/main.go` matches it. */
export interface SidecarStatus {
  readonly state: "starting" | "needs_login" | "needs_https" | "ready";
  readonly authUrl?: string;
  readonly url?: string;
  readonly needsApproval?: boolean;
  readonly needsMagicDns?: boolean;
  readonly provisioningHttps?: boolean;
}

const stateDirectory = (home: string) => join(home, "tailscale");

/** The file that keeps the operator's choice for remote access: `on` or `off`. */
const choiceFile = (home: string) => join(home, "remote-access");

/** Reads the last status that the sidecar wrote. Returns `undefined` before the first write. */
export const readSidecarStatus = (home: string): SidecarStatus | undefined => {
  try {
    return JSON.parse(readFileSync(join(stateDirectory(home), "status.json"), "utf8"));
  } catch {
    return undefined;
  }
};

/** Reads the operator's choice for remote access. Returns `undefined` when the operator never chose. */
export const readRemoteAccessChoice = (home: string): boolean | undefined => {
  try {
    return readFileSync(choiceFile(home), "utf8").trim() === "on";
  } catch {
    return undefined;
  }
};

/** Keeps the operator's choice for remote access, so the next start of the server follows it. */
export const writeRemoteAccessChoice = (home: string, enabled: boolean) => {
  mkdirSync(home, { recursive: true });
  writeFileSync(choiceFile(home), enabled ? "on" : "off");
};

export const sidecarIsBuilt = () => existsSync(SIDECAR_BINARY);

/**
 * Checks whether a `ps -o comm=` output names the sidecar binary. macOS returns the full path
 * (e.g. `/Users/.../clots-sidecar`) while Linux returns only the basename (`clots-sidecar`).
 */
export const isSidecarCommand = (command: string) => basename(command.trim()) === "clots-sidecar";

/** Maps the sidecar's flags and last `status.json` snapshot to the `RemoteAccess` contract. */
export const toRemoteAccess = (
  status: SidecarStatus | undefined,
  built: boolean,
  enabled: boolean,
): RemoteAccess => {
  if (!built) {
    return { state: "unavailable" };
  }

  if (!enabled) {
    return { state: "off" };
  }

  if (status === undefined) {
    return { state: "starting" };
  }

  return {
    state: status.state,
    ...(status.authUrl === undefined ? {} : { authUrl: status.authUrl }),
    ...(status.url === undefined ? {} : { url: status.url }),
    ...(status.needsApproval === true ? { needsApproval: true } : {}),
    ...(status.needsMagicDns === true ? { needsMagicDns: true } : {}),
    ...(status.provisioningHttps === true ? { provisioningHttps: true } : {}),
  };
};

/**
 * Checks whether a process still runs. A stopped child of this server stays in the process table
 * as a zombie until the event loop collects it, and the synchronous wait blocks that loop, so a
 * zombie counts as stopped.
 */
const isProcessRunning = (pid: number) => {
  const state = Bun.spawnSync(["ps", "-p", String(pid), "-o", "stat="])
    .stdout.toString()
    .trim();

  return state !== "" && !state.startsWith("Z");
};

const sleepSync = (ms: number) => {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
};

/**
 * Stops the sidecar that an earlier server left behind and waits briefly for it to exit so two
 * sidecars never share the same Tailscale state directory. `bun --watch` reloads the server inside
 * the same process, so the old sidecar would otherwise keep running.
 */
const stopPreviousSidecar = (pidFile: string) => {
  const pid = Number(existsSync(pidFile) ? readFileSync(pidFile, "utf8") : Number.NaN);
  rmSync(pidFile, { force: true });
  if (!Number.isInteger(pid) || pid <= 0) {
    return;
  }

  // The operating system reuses process ids, so check that this one is still a sidecar.
  const command = Bun.spawnSync(["ps", "-p", String(pid), "-o", "comm="])
    .stdout.toString()
    .trim();

  if (!isSidecarCommand(command)) {
    return;
  }

  try {
    process.kill(pid, "SIGTERM");
  } catch {
    return;
  }

  const deadline = Date.now() + STOP_WAIT_MS;
  while (isProcessRunning(pid)) {
    if (Date.now() >= deadline) {
      try {
        process.kill(pid, "SIGKILL");
      } catch {
        // Already exited.
      }

      return;
    }

    sleepSync(50);
  }
};

/** Stops any recorded sidecar and deletes the Tailscale node state so the next start enrolls fresh. */
export const resetSidecarState = (home: string) => {
  const directory = stateDirectory(home);
  stopPreviousSidecar(join(directory, "sidecar.pid"));
  rmSync(directory, { recursive: true, force: true });
};

/**
 * Runs the sidecar while remote access is on, for as long as the server runs. The operator's
 * stored choice decides. Before the first choice, `ClotsConfig.tailnet` does.
 */
export class Sidecar extends Context.Service<
  Sidecar,
  {
    readonly status: Effect.Effect<RemoteAccess>;
    /** Starts or stops the sidecar and keeps the choice. Returns the new state. */
    setEnabled(enabled: boolean): Effect.Effect<RemoteAccess>;
  }
>()("clots/sidecar/Sidecar") {
  static readonly layer = Layer.effect(
    Sidecar,
    Effect.gen(function* () {
      const config = yield* ClotsConfig;
      const directory = stateDirectory(config.home);
      const pidFile = join(directory, "sidecar.pid");
      const statusFile = join(directory, "status.json");
      let built = sidecarIsBuilt();
      let enabled = readRemoteAccessChoice(config.home) ?? config.tailnet;
      let sidecar: Bun.Subprocess | undefined;
      let pollTimer: ReturnType<typeof setInterval> | undefined;
      let restartTimer: ReturnType<typeof setTimeout> | undefined;
      let restartAttempts = 0;
      let disposed = false;

      // Cached in memory so OriginCheck and status streams never block on disk I/O per request.
      let cached: RemoteAccess = toRemoteAccess(undefined, built, enabled);
      let cachedJson = JSON.stringify(cached);

      const setCached = (next: RemoteAccess) => {
        const encoded = JSON.stringify(next);
        if (encoded !== cachedJson) {
          cached = next;
          cachedJson = encoded;
        }
      };

      const clearRestartTimer = () => {
        if (restartTimer !== undefined) {
          clearTimeout(restartTimer);
          restartTimer = undefined;
        }
      };

      const stopPoller = () => {
        if (pollTimer !== undefined) {
          clearInterval(pollTimer);
          pollTimer = undefined;
        }
      };

      const refreshStatus = () => {
        if (!built || !enabled) {
          return;
        }

        const next = toRemoteAccess(readSidecarStatus(config.home), built, enabled);
        if (next.state === "ready") {
          restartAttempts = 0;
        }

        setCached(next);
      };

      /** Starts the sidecar, after it stops one that an earlier start left behind. */
      const start = () => {
        if (disposed) {
          return;
        }

        clearRestartTimer();
        mkdirSync(directory, { recursive: true });
        stopPreviousSidecar(pidFile);
        // Never serve a status left behind by a previous run before the new sidecar connects.
        rmSync(statusFile, { force: true });
        setCached({ state: "starting" });

        const args = [
          SIDECAR_BINARY,
          "--state-dir",
          directory,
          "--upstream",
          `127.0.0.1:${config.webDevPort ?? config.port}`,
          ...(config.tailnetHostname === undefined ? [] : ["--hostname", config.tailnetHostname]),
        ];

        const child = Bun.spawn(args, { stdout: "inherit", stderr: "inherit" });
        sidecar = child;
        writeFileSync(pidFile, String(child.pid));

        stopPoller();
        pollTimer = setInterval(refreshStatus, STATUS_POLL_MS);

        void child.exited.then((exitCode) => {
          if (disposed || !enabled || sidecar !== child) {
            return;
          }

          sidecar = undefined;
          stopPoller();
          rmSync(statusFile, { force: true });
          rmSync(pidFile, { force: true });
          setCached({ state: "starting" });

          const delayMs = Math.min(
            RESTART_MAX_DELAY_MS,
            RESTART_BASE_DELAY_MS * 2 ** restartAttempts,
          );
          restartAttempts += 1;
          console.warn(
            `clots: Tailscale sidecar exited with code ${exitCode}; restarting in ${Math.round(delayMs / 1000)}s.`,
          );
          restartTimer = setTimeout(start, delayMs);
        });
      };

      /** Stops the sidecar of this server or of an earlier start, and removes its status. */
      const stop = () => {
        clearRestartTimer();
        stopPoller();
        restartAttempts = 0;
        const current = sidecar;
        sidecar = undefined;
        current?.kill();
        stopPreviousSidecar(pidFile);
        rmSync(statusFile, { force: true });
        setCached(toRemoteAccess(undefined, built, false));
      };

      if (!built) {
        yield* Effect.logWarning(
          "The sidecar is not built, so clots is reachable on this machine only.",
        );
      } else if (enabled) {
        start();
      } else {
        stop();
        yield* Effect.logInfo("Remote access is off, so clots is reachable on this machine only.");
      }

      yield* Effect.addFinalizer(() =>
        Effect.sync(() => {
          disposed = true;
          clearRestartTimer();
          stopPoller();
          sidecar?.kill();
          sidecar = undefined;
          rmSync(statusFile, { force: true });
          rmSync(pidFile, { force: true });
        }),
      );

      return Sidecar.of({
        status: Effect.sync(() => cached),

        setEnabled: (next) =>
          Effect.sync(() => {
            if (!built) {
              built = sidecarIsBuilt();
            }

            if (!built || next === enabled) {
              return cached;
            }

            writeRemoteAccessChoice(config.home, next);
            enabled = next;

            if (next) {
              start();
            } else {
              stop();
            }

            return cached;
          }),
      });
    }),
  );
}
