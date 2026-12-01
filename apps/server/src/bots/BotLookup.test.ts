import type { BotId } from "@clots/contracts";
import { expect, test } from "bun:test";

import { botsInProjectOf, lookUpBot } from "./BotLookup.ts";
import type { StoredBot } from "./BotRepository.ts";

/** Builds a bot with only the fields that the lookup reads. */
const bot = (id: string, name: string, projectId: string | null) =>
  ({ id: id as BotId, name, projectId }) as StoredBot;

const bots = [
  bot("yapper-engineer", "Engineer", "yapper"),
  bot("clots-engineer", "Engineer", "clots"),
  bot("clots-designer", "Designer", "clots"),
  bot("personal-engineer", "Engineer", null),
  bot("personal-scout", "Scout", null),
];
const designer = "clots-designer" as BotId;

/** Gives the id of the bot that a reference points to, or nothing when the lookup refuses it. */
const idOf = (caller: string, reference: string, list = bots) => {
  const found = lookUpBot(list, caller as BotId, reference);

  return typeof found === "string" ? undefined : (found.id as string);
};

test("a name that bots of several projects share means the bot of the caller's project", () => {
  expect(idOf("clots-designer", "@engineer")).toBe("clots-engineer");
  expect(idOf("yapper-engineer", "Engineer")).toBe("yapper-engineer");
});

test("a bot of another project is out of reach, by its name and by its id", () => {
  expect(lookUpBot(bots, designer, "@Scout")).toStartWith(
    "No bot in your project has the name or id",
  );
  expect(lookUpBot(bots, designer, "yapper-engineer")).toStartWith(
    "No bot in your project has the name or id",
  );
});

test("the bots without a project are a group of their own", () => {
  expect(idOf("personal-scout", "Engineer")).toBe("personal-engineer");
  expect(idOf("personal-scout", "clots-engineer")).toBeUndefined();
  expect(idOf("clots-designer", "personal-engineer")).toBeUndefined();
  expect(botsInProjectOf(bots, "personal-scout" as BotId).map((each) => each.id as string)).toEqual(
    ["personal-engineer", "personal-scout"],
  );
});

test("a name that two bots of one project share gives their ids instead of a bot", () => {
  const list = [...bots, bot("clots-engineer-2", "engineer", "clots")];
  const found = lookUpBot(list, designer, "@Engineer");

  expect(found).toContain("clots-engineer, clots-engineer-2");
  expect(idOf("clots-designer", "clots-engineer-2", list)).toBe("clots-engineer-2");
});

test("a bot that moved reaches the bots of its current project", () => {
  const moved = bots.map((each) =>
    each.id === designer ? { ...each, projectId: "yapper" } : each,
  );

  expect(idOf("clots-designer", "Engineer", moved)).toBe("yapper-engineer");
  expect(idOf("clots-designer", "clots-engineer", moved)).toBeUndefined();
});
