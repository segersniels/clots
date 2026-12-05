import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  isSidecarCommand,
  readRemoteAccessChoice,
  resetSidecarState,
  toRemoteAccess,
  writeRemoteAccessChoice,
} from "./Sidecar.ts";

const newHome = () => join(mkdtempSync(join(tmpdir(), "clots-sidecar-")), "home");

test("a server where the operator never chose has no remote access choice", () => {
  expect(readRemoteAccessChoice(newHome())).toBeUndefined();
});

test("the remote access choice survives a restart, and the last choice wins", () => {
  const home = newHome();

  writeRemoteAccessChoice(home, true);
  expect(readRemoteAccessChoice(home)).toBe(true);

  writeRemoteAccessChoice(home, false);
  expect(readRemoteAccessChoice(home)).toBe(false);
});

test("isSidecarCommand matches both Linux basenames and macOS full paths", () => {
  expect(isSidecarCommand("clots-sidecar")).toBe(true);
  expect(isSidecarCommand("/Users/alice/.local/share/clots/clots-sidecar")).toBe(true);
  expect(isSidecarCommand("  /opt/clots/clots-sidecar\n")).toBe(true);
  expect(isSidecarCommand("/usr/bin/clots")).toBe(false);
  expect(isSidecarCommand("node")).toBe(false);
  expect(isSidecarCommand("")).toBe(false);
});

test("toRemoteAccess maps sidecar status flags accurately", () => {
  expect(toRemoteAccess(undefined, false, true)).toEqual({ state: "unavailable" });
  expect(toRemoteAccess(undefined, true, false)).toEqual({ state: "off" });
  expect(toRemoteAccess(undefined, true, true)).toEqual({ state: "starting" });
  expect(toRemoteAccess({ state: "starting", provisioningHttps: true }, true, true)).toEqual({
    state: "starting",
    provisioningHttps: true,
  });
  expect(toRemoteAccess({ state: "needs_login", needsApproval: true }, true, true)).toEqual({
    state: "needs_login",
    needsApproval: true,
  });
  expect(toRemoteAccess({ state: "needs_https", needsMagicDns: true }, true, true)).toEqual({
    state: "needs_https",
    needsMagicDns: true,
  });
  expect(
    toRemoteAccess({ state: "ready", url: "https://clots.tail1234.ts.net" }, true, true),
  ).toEqual({
    state: "ready",
    url: "https://clots.tail1234.ts.net",
  });
});

test("resetSidecarState removes the tailscale directory", () => {
  const home = newHome();
  const tailscaleDir = join(home, "tailscale");
  mkdirSync(tailscaleDir, { recursive: true });
  writeFileSync(join(tailscaleDir, "status.json"), '{"state":"ready"}');

  resetSidecarState(home);

  expect(existsSync(tailscaleDir)).toBe(false);
});
