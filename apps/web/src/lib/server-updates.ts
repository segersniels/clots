import type { AppServer } from "@clots/client-runtime";
import type { AppUpdateState, UpdateInfo } from "@clots/contracts";

/** The step of a server update that this client started. A server without one is idle. */
export type ServerPhase =
  | { readonly name: "downloading"; readonly target: string }
  | { readonly name: "restarting"; readonly target: string }
  | { readonly name: "done"; readonly target: string }
  | { readonly name: "failed"; readonly message: string };

/** Gives the phases with `key` set to `next`, or without `key` for a server that turned idle. */
export const withPhase = (
  phases: Readonly<Record<string, ServerPhase>>,
  key: string,
  next: ServerPhase | undefined,
): Record<string, ServerPhase> => {
  const others = Object.fromEntries(Object.entries(phases).filter(([each]) => each !== key));

  return next === undefined ? others : { ...others, [key]: next };
};

/** One server's row in the update popover. */
export interface ServerEntry {
  readonly key: string;
  readonly name: string;
  readonly version: string;
  readonly phase: ServerPhase | undefined;
}

/**
 * Lists the servers that get an update row: each server with an update that it can install, and each
 * server whose update runs or just ended. A server that did not answer the check has no info, so no row.
 */
export const serverEntries = (
  list: ReadonlyArray<AppServer>,
  infos: Readonly<Record<string, UpdateInfo>>,
  phases: Readonly<Record<string, ServerPhase>>,
): ServerEntry[] =>
  list.flatMap((server) => {
    const info = infos[server.key];
    const phase = phases[server.key];

    if (info?.latest === undefined || (!info.serverUpdate && phase === undefined)) {
      return [];
    }

    return [{ key: server.key, name: server.name, version: info.latest.version, phase }];
  });

export type PillView = "available" | "running" | "checking" | "current";

/** Picks the pill for the updates, or none when no update is left. The popover rows show the details. */
export const pillViewOf = ({
  check,
  servers,
  app,
  appUpdate,
}: {
  check: "idle" | "checking" | "current";
  servers: ReadonlyArray<ServerEntry>;
  app: AppUpdateState;
  appUpdate: boolean;
}): PillView | undefined => {
  if (check !== "idle") {
    return check;
  }

  // A finished server update keeps the spinner until its row leaves, so the pill does not flash the arrow before it goes.
  if (servers.some(({ phase }) => phase !== undefined && phase.name !== "failed")) {
    return "running";
  }

  if (app.status === "downloading") {
    return "running";
  }

  // A failed server update keeps the pill until its row leaves the popover.
  return servers.length > 0 || appUpdate ? "available" : undefined;
};

/** Gives the popover's heading. It counts the rows on screen, so a finished server row still counts until it leaves. */
export const headingOf = (
  servers: ReadonlyArray<ServerEntry>,
  appUpdate: boolean,
  app: AppUpdateState,
) => {
  const count = servers.length + (appUpdate ? 1 : 0);

  if (servers.some(({ phase }) => phase?.name === "failed") || app.status === "failed") {
    return "Update failed";
  }

  if (count > 1) {
    return `${count} updates`;
  }

  if (app.status === "ready") {
    return "Ready to restart";
  }

  return "Update available";
};
