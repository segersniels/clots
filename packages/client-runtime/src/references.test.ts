import type { BotId, BotSummary } from "@clots/contracts";
import { expect, test } from "bun:test";

import {
  botsByMention,
  CHIP_MARK,
  knownNames,
  mentionableBots,
  prepareReferences,
  splitReferences,
} from "./references.ts";

const known = knownNames(["review"], ["Designer"]);

test("a bot reply gets chips and keeps its markdown line breaks", () => {
  const { markdown, chips } = prepareReferences("Ask @Designer\nabout `@Designer`.", known, false);

  expect(markdown).toBe(`Ask \`${CHIP_MARK}0\`\nabout \`@Designer\`.`);
  expect(chips).toEqual([{ kind: "bot", name: "Designer" }]);
});

test("a typed message keeps each line break", () => {
  const { markdown } = prepareReferences("Run /review\nnow", known, true);

  expect(markdown).toBe(`Run \`${CHIP_MARK}0\`  \nnow`);
});

test("a reference in bold or in brackets is a chip, and one in an address or a path is not", () => {
  const names = knownNames(["review"], ["Mobile Engineer", "Bob"]);
  const chips = (text: string) =>
    splitReferences(text, names)
      .filter((part) => part.reference !== null)
      .map((part) => part.reference!.name);

  expect(chips("- **@Mobile Engineer** has 1")).toEqual(["Mobile Engineer"]);
  expect(chips("*@Bob* and (@Bob) and run **/review**")).toEqual(["Bob", "Bob", "review"]);
  expect(chips("mail me@Bob, open ./review or src/review")).toEqual([]);
});

test("a Personal bot can mention the bots of all projects, and a shared name gets the project", () => {
  const bot = (id: string, name: string, projectId: string | null) =>
    ({ id: id as BotId, name, projectId, statusLine: "Ready" }) as BotSummary;
  const bots = [
    bot("helper", "Helper", null),
    bot("site-engineer", "Engineer", "site"),
    bot("blog-engineer", "Engineer", "blog"),
    bot("blog-writer", "Writer", "blog"),
  ];
  const projects = [
    { id: "site", name: "Site" },
    { id: "blog", name: "Blog" },
  ];
  const listed = (botId: string, projectId: string | null) =>
    mentionableBots(bots, projects, botId as BotId, projectId).map(
      ({ mention, description }) => `@${mention} | ${description}`,
    );

  expect(listed("helper", null)).toEqual([
    "@Engineer (Site) | Site · Ready",
    "@Engineer (Blog) | Blog · Ready",
    "@Writer | Blog · Ready",
  ]);
  expect(listed("blog-writer", "blog")).toEqual(["@Engineer | Ready"]);

  const mentioned = (text: string, projectId: string | null) => {
    const named = botsByMention(bots, projects, projectId);
    const names = knownNames(
      [],
      named.map((each) => each.name),
    );

    return splitReferences(text, names)
      .flatMap((part) => part.reference ?? [])
      .map((reference) => named.find((each) => each.name === reference.name)?.id as string);
  };

  expect(mentioned("Ask @Engineer (Blog) and @Engineer (Site)", null)).toEqual([
    "blog-engineer",
    "site-engineer",
  ]);
  expect(mentioned("Ask @Engineer", "blog")).toEqual(["blog-engineer"]);
});

test("a shared name means the Personal bot in a project without a bot of that name", () => {
  const bot = (id: string, projectId: string | null) =>
    ({ id: id as BotId, name: "Bob", projectId }) as BotSummary;
  const projects = [{ id: "site", name: "Site" }];
  const [first] = botsByMention([bot("site-bob", "site"), bot("my-bob", null)], projects, "blog");

  // Only a Personal bot reaches other projects.
  expect(first?.id as string).toBe("my-bob");
});
