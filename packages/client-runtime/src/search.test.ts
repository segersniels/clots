import type { BotSummary } from "@clots/contracts";
import { expect, test } from "bun:test";

import { byRecent, matchLine } from "./search.ts";

test("the line with the match shows as plain text", () => {
  expect(matchLine("# Plan\n\n- **Deploy** the `site`  today", "deploy")).toBe(
    "- Deploy the site today",
  );
});

test("a message without the term on one line shows its first line", () => {
  expect(matchLine("first line\nsecond line", "absent")).toBe("first line");
  expect(matchLine("", "absent")).toBe("");
});

test("a match far into the line cuts the start of the line", () => {
  const lead = "a".repeat(36);

  expect(matchLine(`${lead}needle`, "needle")).toBe(`${lead}needle`);
  expect(matchLine(`b${lead}needle after`, "needle")).toBe(`…${"a".repeat(24)}needle after`);
});

test("the bots sort by their last message, and the list that came in stays as it was", () => {
  const bot = (id: string, lastMessageAt: number | null) => ({ id, lastMessageAt }) as BotSummary;
  const bots = [bot("old", 1), bot("silent", null), bot("new", 2)];

  expect(byRecent(bots).map((each) => each.id as string)).toEqual(["new", "old", "silent"]);
  expect(bots.map((each) => each.id as string)).toEqual(["old", "silent", "new"]);
});
