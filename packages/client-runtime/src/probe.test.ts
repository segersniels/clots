import { findProbeError, type ProbeResponse } from "@clots/contracts";
import { expect, test } from "bun:test";

/** Builds the answer of a server from a real `Response`, as the apps pass it. */
const answer = (body: string, status = 200, contentType = "text/html"): ProbeResponse =>
  new Response(body, { status, headers: { "content-type": contentType } });

test("a descriptor with a name is a clots server", async () => {
  expect(await findProbeError(answer('{"name":"Mini"}', 200, "application/json"))).toBeNull();
});

test("JSON without a name, or broken JSON, is not a clots server", async () => {
  expect(await findProbeError(answer('{"ok":true}', 200, "application/json"))).toBe(
    "Not a clots server",
  );
  expect(await findProbeError(answer("{", 200, "application/json; charset=utf-8"))).toBe(
    "Not a clots server",
  );
});

test("an older server answers with the page of the client", async () => {
  expect(await findProbeError(answer("<html><title>clots</title></html>"))).toBeNull();
  expect(await findProbeError(answer("<html><title>Router</title></html>"))).toBe(
    "Not a clots server",
  );
});

test("a refusal of Tailscale tells whether the account is not admitted", async () => {
  expect(await findProbeError(answer("peer not admitted", 403))).toBe(
    "This Tailscale account is not admitted",
  );
  expect(await findProbeError(answer("forbidden", 403))).toBe("Access denied (HTTP 403)");
});

test("another failed status shows its number", async () => {
  expect(await findProbeError(answer("", 502))).toBe(
    "Server not reachable behind Tailscale (HTTP 502)",
  );
  expect(await findProbeError(answer("", 404))).toBe("HTTP 404");
});
