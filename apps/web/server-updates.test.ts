import type { AppServer } from "@clots/client-runtime";
import type { AppUpdateState, UpdateInfo } from "@clots/contracts";
import { describe, expect, test } from "bun:test";

import {
  headingOf,
  pillViewOf,
  serverEntries,
  withPhase,
  type ServerPhase,
} from "./src/lib/server-updates.ts";

const server = (key: string, name: string): AppServer => ({
  key,
  name,
  state: "connected",
  live: true,
  primary: key === "main",
  info: null,
  url: undefined,
  linkedUrls: [],
});

const list = [server("main", "titus"), server("mbp", "MacBook"), server("pi", "Pi")];
const newer: UpdateInfo = {
  current: "1.0.0",
  latest: { version: "1.1.0", url: "https://example.com" },
  serverUpdate: true,
};
const manual: UpdateInfo = { ...newer, serverUpdate: false };
const off: AppUpdateState = { status: "off" };

describe("serverEntries", () => {
  test("lists each server that can update itself, with its own name", () => {
    const entries = serverEntries(list, { main: newer, mbp: newer }, {});

    expect(entries.map((entry) => [entry.key, entry.name, entry.version])).toEqual([
      ["main", "titus", "1.1.0"],
      ["mbp", "MacBook", "1.1.0"],
    ]);
  });

  test("leaves out a server that cannot update itself and one that did not answer", () => {
    expect(serverEntries(list, { mbp: manual }, {})).toEqual([]);
  });

  test("keeps a server whose update runs, after it reports no update", () => {
    const restarting: ServerPhase = { name: "restarting", target: "1.1.0" };
    const entries = serverEntries(list, { main: newer, pi: manual }, { pi: restarting });

    expect(entries.map((entry) => [entry.key, entry.phase])).toEqual([
      ["main", undefined],
      ["pi", restarting],
    ]);
  });
});

test("withPhase sets one server's phase and leaves the others", () => {
  const failed: ServerPhase = { name: "failed", message: "No disk space." };
  const done: ServerPhase = { name: "done", target: "1.1.0" };

  expect(withPhase({ main: failed }, "mbp", done)).toEqual({ main: failed, mbp: done });
  expect(withPhase({ main: failed, mbp: done }, "mbp", undefined)).toEqual({ main: failed });
});

describe("the pill", () => {
  test("counts every server row and the app row in the heading", () => {
    const entries = serverEntries(list, { main: newer, mbp: newer, pi: newer }, {});

    expect(headingOf(entries, false, off)).toBe("3 updates");
    expect(headingOf(entries, true, off)).toBe("4 updates");
    expect(headingOf(entries.slice(0, 1), false, off)).toBe("Update available");
  });

  test("spins while any server updates, and goes without updates", () => {
    const entries = serverEntries(
      list,
      { main: newer, mbp: newer },
      { mbp: { name: "downloading", target: "1.1.0" } },
    );
    const pill = { check: "idle" as const, app: off, appUpdate: false };

    expect(pillViewOf({ ...pill, servers: entries })).toBe("running");
    expect(pillViewOf({ ...pill, servers: entries.slice(0, 1) })).toBe("available");
    expect(pillViewOf({ ...pill, servers: [] })).toBeUndefined();
  });
});
