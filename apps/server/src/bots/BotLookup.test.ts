import type { BotId } from "@clots/contracts";
import { expect, test } from "bun:test";

import { botsInProjectOf, lookUpBot } from "./BotLookup.ts";
import type { StoredBot } from "./BotRepository.ts";

/** Builds a bot with only the fields that the lookup reads. */
const bot = (id: string, name: string, projectId: string | null) =>
  ({ id: id as BotId, name, projectId, projectName: projectId }) as StoredBot;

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

/** Builds a bot of a linked server, whose project id differs from this server's id for the same project. */
const linkedBot = (id: string, name: string, projectName: string | null) =>
  ({
    id: id as BotId,
    name,
    projectId: `mbp-${projectName}`,
    projectName,
  }) as StoredBot;

const linked = [
  linkedBot("mbp-qa", "iOS QA", "clots"),
  linkedBot("mbp-yapper", "Tester", "yapper"),
  linkedBot("mbp-scout", "Scout", null),
];

test("a bot of a linked server in a project with the same name is reached by its name and its id", () => {
  const idOfLinked = (caller: string, reference: string) => {
    const found = lookUpBot(bots, caller as BotId, reference, linked);

    return typeof found === "string" ? undefined : (found.id as string);
  };

  expect(idOfLinked("clots-designer", "@ios qa")).toBe("mbp-qa");
  expect(idOfLinked("clots-designer", "mbp-qa")).toBe("mbp-qa");
  expect(idOfLinked("clots-designer", "Tester")).toBeUndefined();
});

test("Personal bots reach the Personal bots of a linked server", () => {
  expect(
    botsInProjectOf(bots, "personal-engineer" as BotId, linked).map((each) => each.id as string),
  ).toEqual(["personal-engineer", "personal-scout", "mbp-scout"]);
});

test("a name that a local bot and a linked bot share gives their ids instead of a bot", () => {
  const found = lookUpBot(bots, "clots-engineer" as BotId, "Designer", [
    linkedBot("mbp-designer", "Designer", "clots"),
  ]);

  expect(found).toContain("clots-designer, mbp-designer");
});
