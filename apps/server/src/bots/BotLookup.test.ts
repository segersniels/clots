import type { BotId } from "@clots/contracts";
import { expect, test } from "bun:test";

import { botsInProjectOf, isNameTaken, lookUpBot, reachableBots, senderName } from "./BotLookup.ts";
import type { StoredBot } from "./BotRepository.ts";

/** Builds a bot with only the fields that the lookup reads. */
const bot = (id: string, name: string, projectId: string | null) =>
  ({ id: id as BotId, name, projectId, projectName: projectId }) as StoredBot;

/** Builds a bot of a linked server, whose project id differs from this server's id for the same project. */
const linkedBot = (id: string, name: string, projectName: string | null) =>
  ({
    id: id as BotId,
    name,
    projectId: projectName === null ? null : `mbp-${projectName}`,
    projectName,
  }) as StoredBot;

const bots = [
  bot("yapper-engineer", "Engineer", "yapper"),
  bot("clots-engineer", "Engineer", "clots"),
  bot("clots-designer", "Designer", "clots"),
  bot("personal-writer", "Writer", null),
  bot("personal-scout", "Scout", null),
];
const linked = [
  linkedBot("mbp-qa", "iOS QA", "clots"),
  linkedBot("mbp-yapper", "Tester", "yapper"),
  linkedBot("mbp-helper", "Helper", null),
];

const idsOf = (list: ReadonlyArray<StoredBot>) => list.map((each) => each.id as string);

/** Finds a bot to read or message. Gives its id, or the reason that the caller reads. */
const reach = (caller: string, reference: string, list = bots, linkedBots = linked) => {
  const found = lookUpBot(reachableBots(list, caller as BotId, linkedBots), reference);

  return typeof found === "string" ? found : (found.id as string);
};

/** Finds a bot to clone, change or delete. Gives its id, or the reason that the caller reads. */
const manage = (caller: string, reference: string) => {
  const found = lookUpBot(botsInProjectOf(bots, caller as BotId), reference);

  return typeof found === "string" ? found : (found.id as string);
};

test("a project bot reaches only the bots of its own project, here and on a linked server", () => {
  expect(idsOf(reachableBots(bots, "clots-designer" as BotId, linked))).toEqual([
    "clots-engineer",
    "clots-designer",
    "mbp-qa",
  ]);
  expect(reach("clots-designer", "@engineer")).toBe("clots-engineer");
  expect(reach("clots-designer", "@ios qa")).toBe("mbp-qa");

  for (const outside of ["@Scout", "personal-scout", "yapper-engineer", "Tester", "mbp-helper"]) {
    expect(reach("clots-designer", outside)).toStartWith("No bot that you can use here");
  }
});

test("a Personal bot reaches the bots of all projects, here and on a linked server", () => {
  expect(idsOf(reachableBots(bots, "personal-scout" as BotId, linked))).toEqual(
    idsOf([...bots, ...linked]),
  );
  expect(reach("personal-scout", "@Designer")).toBe("clots-designer");
  expect(reach("personal-scout", "Tester")).toBe("mbp-yapper");
});

test("a Personal bot clones, changes and deletes only Personal bots", () => {
  expect(manage("personal-scout", "@Writer")).toBe("personal-writer");
  expect(manage("personal-scout", "@Designer")).toStartWith("No bot that you can use here");
  expect(manage("personal-scout", "clots-designer")).toStartWith("No bot that you can use here");
  expect(isNameTaken(bots, "personal-scout" as BotId, "Designer")).toBe(false);
});

test("a name that several bots share gives their ids and projects instead of a bot", () => {
  expect(reach("personal-scout", "@Engineer")).toContain(
    "yapper-engineer (project yapper), clots-engineer (project clots)",
  );
  expect(reach("personal-scout", "clots-engineer")).toBe("clots-engineer");

  // A Personal bot with the name is no better guess than a project bot.
  const withPersonal = [...bots, bot("personal-designer", "Designer", null)];
  expect(reach("personal-scout", "Designer", withPersonal)).toContain(
    "clots-designer (project clots), personal-designer (no project)",
  );

  const twin = [linkedBot("mbp-designer", "Designer", "clots")];
  expect(reach("clots-engineer", "Designer", bots, twin)).toContain(
    "clots-designer (project clots), mbp-designer (project clots)",
  );
});

test("a bot that moved reaches the bots of its current project", () => {
  const moved = bots.map((each) =>
    each.id === "clots-designer" ? { ...each, projectId: "yapper", projectName: "yapper" } : each,
  );

  expect(reach("clots-designer", "Engineer", moved)).toBe("yapper-engineer");
  expect(reach("clots-designer", "clots-engineer", moved)).toStartWith("No bot that you can use");
});

test("a sender gets its project only when the receiver's project has the same name", () => {
  const helper = bot("personal-bob", "Bob", null);
  const teammate = bot("clots-bob", "Bob", "clots");
  const receiver = bot("clots-designer", "Designer", "clots");
  const elsewhere = bot("site-designer", "Designer", "site");
  const list = [helper, teammate, receiver, elsewhere];

  expect(senderName(list, helper, receiver)).toBe("Bob (Personal)");
  expect(senderName(list, teammate, receiver)).toBe("Bob");
  expect(senderName(list, helper, elsewhere)).toBe("Bob");
});
