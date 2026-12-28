import { CredentialValues } from "@clots/contracts";
import { expect, test } from "bun:test";
import { Redacted, Schema } from "effect";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { browserHoldFile, waitForHold } from "./BotChrome.ts";

test("a typed password shows in no log or error, and the server can still read it", () => {
  const values = Schema.decodeUnknownSync(CredentialValues)({ password: "made-up-secret" });

  expect(Bun.inspect(values)).not.toContain("made-up-secret");
  expect(JSON.stringify(values)).not.toContain("made-up-secret");
  expect(Redacted.value(values.password!)).toBe("made-up-secret");
});

test("a browser command waits while the server fills in a login", async () => {
  const profile = join(mkdtempSync(join(tmpdir(), "clots-hold-")), "profile");
  writeFileSync(browserHoldFile(profile), String(Date.now() + 10_000));

  let ran = false;
  const command = waitForHold(profile).then(() => {
    ran = true;
  });
  await Bun.sleep(250);
  expect(ran).toBe(false);

  rmSync(browserHoldFile(profile));
  await command;
  expect(ran).toBe(true);
});

test("a hold that a stopped server left behind ends by itself", async () => {
  const profile = join(mkdtempSync(join(tmpdir(), "clots-hold-")), "profile");
  writeFileSync(browserHoldFile(profile), String(Date.now() + 200));

  await waitForHold(profile);
});
