import type { Account, UsageWindow } from "@clots/contracts";
import { expect, test } from "bun:test";

import { highestOf, initialsOf, levelOf } from "./usage.ts";

/** Builds a usage window with only the fields that the helpers read. */
const window = (percent: number, critical = false) =>
  ({ kind: "week", percent, critical }) as unknown as UsageWindow;

test("a limit is near from 80 percent, and critical only when Claude marks it", () => {
  expect(levelOf(window(79))).toBe("normal");
  expect(levelOf(window(80))).toBe("near");
  expect(levelOf(window(10, true))).toBe("critical");
  expect(levelOf(undefined)).toBe("normal");
});

test("the highest window is the first one with the highest percentage", () => {
  const first = window(60);

  expect(highestOf([window(20), first, window(60)])).toBe(first);
  expect(highestOf([])).toBeUndefined();
  expect(highestOf(null)).toBeUndefined();
});

test("the initials come from the first and the last name, or from the email without a name", () => {
  const account = (fields: Partial<Account>) => fields as Account;

  expect(initialsOf(account({ name: "Ada King Lovelace" }))).toBe("AL");
  expect(initialsOf(account({ name: "Ada" }))).toBe("A");
  expect(initialsOf(account({ email: "ada@example.com" }))).toBe("a");
  expect(initialsOf(undefined)).toBe("");
});
