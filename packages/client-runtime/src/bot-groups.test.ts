import type { BotId, BotSummary, Project } from "@clots/contracts";
import { expect, test } from "bun:test";

import { botRows, groupBots, groupOrder, PERSONAL, PINNED } from "./bot-groups.ts";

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
