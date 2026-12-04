import type { BotId, BotSummary } from "@clots/contracts";
import { expect, test } from "bun:test";

import { unreadInFamily, unreadInProject } from "./src/lib/mark-read.ts";

/** Builds a bot with only the fields that the mark-read helpers read. */
const bot = (id: string, fields: Partial<BotSummary>) =>
  ({ id: id as BotId, projectId: null, clonedFrom: null, unread: false, ...fields }) as BotSummary;

const bots = [
  bot("lead", { projectId: "site", unread: true }),
  bot("clone", { projectId: "site", clonedFrom: "lead" as BotId, unread: true }),
  bot("read", { projectId: "site" }),
  bot("other", { projectId: "launch", unread: true }),
  bot("personal", { unread: true }),
];

test("a project marks only its own unread bots", () => {
  expect(unreadInProject(bots, "site").map((each) => each.id)).toEqual(["lead", "clone"]);
  expect(unreadInProject(bots, "empty")).toEqual([]);
});

test("a bot marks itself and its unread clones", () => {
  expect(unreadInFamily(bots, "lead" as BotId).map((each) => each.id)).toEqual(["lead", "clone"]);
  expect(unreadInFamily(bots, "read" as BotId)).toEqual([]);
});
