import type { BotId, BotSummary, Project } from "@clots/contracts";
import { expect, test } from "bun:test";

import {
  botRows,
  groupBots,
  groupOrder,
  inboxSections,
  PERSONAL,
  PINNED,
  unreadInFamily,
  unreadInProject,
} from "./bot-groups.ts";

const bot = (id: string, changes: Partial<BotSummary> = {}) =>
  ({
    id: id as BotId,
    projectId: null,
    clonedFrom: null,
    pinned: false,
    unread: false,
    status: "idle",
    ...changes,
  }) as BotSummary;

const project = (id: string) => ({ id, name: id, directory: null }) as Project;

test("a clone shows under its orchestrator when both are in the same group", () => {
  const bots = [bot("lead"), bot("clone", { clonedFrom: "lead" as BotId })];
  const groups = groupBots(bots, []);

  expect(groups[PERSONAL]).toEqual(["lead" as BotId]);
  expect(botRows(bots, groups[PERSONAL]!)[0]!.clones.map((clone) => clone.id)).toEqual([
    "clone" as BotId,
  ]);
});

test("a clone in another group than its orchestrator is a top-level row", () => {
  const bots = [bot("lead"), bot("clone", { clonedFrom: "lead" as BotId, projectId: "web" })];
  const groups = groupBots(bots, [project("web")]);

  expect(groups["web"]).toEqual(["clone" as BotId]);
  expect(botRows(bots, groups[PERSONAL]!)[0]!.clones).toEqual([]);
});

test("a pinned bot shows only in the pinned group", () => {
  const groups = groupBots([bot("a", { pinned: true, projectId: "web" })], [project("web")]);

  expect(groups[PINNED]).toEqual(["a" as BotId]);
  expect(groups["web"]).toEqual([]);
});

test("Personal sits after the first `personalIndex` projects", () => {
  expect(groupOrder([project("a"), project("b")], 1)).toEqual(["a", PERSONAL, "b"]);
});

/** Builds a bot with only the fields that the mark-read helpers read. */
const readable = (id: string, fields: Partial<BotSummary>) =>
  ({ id: id as BotId, projectId: null, clonedFrom: null, unread: false, ...fields }) as BotSummary;

const readableBots = [
  readable("lead", { projectId: "site", unread: true }),
  readable("clone", { projectId: "site", clonedFrom: "lead" as BotId, unread: true }),
  readable("read", { projectId: "site" }),
  readable("other", { projectId: "launch", unread: true }),
  readable("personal", { unread: true }),
];

/** Lists the ids of bots as plain text, to compare them. */
const idsOf = (bots: ReadonlyArray<BotSummary>) => bots.map((each) => each.id as string);

test("a project marks only its own unread bots", () => {
  expect(idsOf(unreadInProject(readableBots, "site"))).toEqual(["lead", "clone"]);
  expect(unreadInProject(readableBots, "empty")).toEqual([]);
});

test("a bot marks itself and its unread clones", () => {
  expect(idsOf(unreadInFamily(readableBots, "lead" as BotId))).toEqual(["lead", "clone"]);
  expect(unreadInFamily(readableBots, "read" as BotId)).toEqual([]);
});

test("the inbox sorts rows by what needs the operator, newest first, and leaves out empty sections", () => {
  const rows = [
    bot("idle", { lastMessageAt: 5 }),
    bot("asks", { status: "waiting", unread: true, lastMessageAt: 1 }),
    bot("replied", { unread: true, lastMessageAt: 2 }),
    bot("busy", { status: "working", lastMessageAt: 3 }),
    bot("older", { lastMessageAt: 4 }),
    bot("never"),
  ].map((each) => ({ bot: each, clones: [] }));

  expect(
    inboxSections(rows).map((section) => [
      section.id,
      section.rows.map((row) => String(row.bot.id)),
    ]),
  ).toEqual([
    ["needs-you", ["asks"]],
    ["new", ["replied"]],
    ["working", ["busy"]],
    ["done", ["idle", "older", "never"]],
  ]);
  expect(inboxSections([{ bot: bot("read"), clones: [] }]).map((section) => section.id)).toEqual([
    "done",
  ]);
});

test("a row in the inbox takes the most urgent section of its bot and its clones", () => {
  const row = {
    bot: bot("lead", { status: "working" }),
    clones: [bot("clone", { status: "waiting", clonedFrom: "lead" as BotId })],
  };

  expect(inboxSections([row]).map((section) => section.id)).toEqual(["needs-you"]);
});
