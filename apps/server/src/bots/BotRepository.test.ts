import { SqliteClient } from "@effect/sql-sqlite-bun";
import { expect, test } from "bun:test";
import { Effect, Layer } from "effect";
import { SqlClient } from "effect/sql";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { ClotsConfig } from "../config.ts";
import { MigrationsLayer } from "../persistence/Migrations.ts";
import { BotRepository, searchSnippet } from "./BotRepository.ts";
import { createTeammate } from "./BotSessions.ts";

const newScout = { name: "Scout", instructions: "", color: "blue", shape: "drop" } as const;
const newAtlas = { ...newScout, name: "Atlas" };

/** Runs a repository program against a new in-memory database. */
const run = <A>(program: Effect.Effect<A, never, BotRepository | SqlClient.SqlClient>) => {
  const config = Layer.succeed(ClotsConfig, {
    home: mkdtempSync(join(tmpdir(), "clots-test-")),
    port: 0,
    claudePath: "claude",
    webRoot: undefined,
    webDevPort: undefined,
    tailnet: false,
  });
  const sql = MigrationsLayer.pipe(
    Layer.provideMerge(SqliteClient.layer({ filename: ":memory:" })),
  );

  return Effect.runPromise(
    program.pipe(
      Effect.provide(BotRepository.layer.pipe(Layer.provideMerge(sql), Layer.provide(config))),
    ),
  );
};

test("a new bot gets a working directory, a thread and its own browser port", async () => {
  const [first, second] = await run(
    Effect.gen(function* () {
      const bots = yield* BotRepository;

      return [
        yield* bots.create({ ...newScout, instructions: "Be brief." }),
        yield* bots.create(newAtlas),
      ] as const;
    }),
  );

  expect(first.workingDirectory).toEndWith(first.id);
  expect(first.sdkSessionId).toBeNull();
  expect(second.browserStreamPort).toBe(first.browserStreamPort + 1);
});

test("messages get rising sequences per bot, and the cursor skips what a client has", async () => {
  const afterFirst = await run(
    Effect.gen(function* () {
      const bots = yield* BotRepository;
      const scout = yield* bots.create(newScout);
      const atlas = yield* bots.create(newAtlas);

      yield* bots.appendMessage(scout.id, "user", "one");
      yield* bots.appendMessage(atlas.id, "user", "other bot");
      yield* bots.appendMessage(scout.id, "assistant", "two");

      return yield* bots.messagesAfter(scout.id, 1);
    }),
  );

  expect(afterFirst.map((message) => [message.sequence, message.text])).toEqual([[2, "two"]]);
});

test("messages come one page at a time, before or after a place in the thread", async () => {
  const [lastPage, pageBefore, fewBefore, fewAfter, afterToTheEnd, pastTheEnd] = await run(
    Effect.gen(function* () {
      const bots = yield* BotRepository;
      const scout = yield* bots.create(newScout);

      for (let number = 1; number <= 120; number += 1) {
        yield* bots.appendMessage(scout.id, "user", String(number));
      }

      return [
        yield* bots.messagesBefore(scout.id, Number.MAX_SAFE_INTEGER),
        yield* bots.messagesBefore(scout.id, 71),
        yield* bots.messagesBefore(scout.id, 40, 5),
        yield* bots.messagesAfter(scout.id, 39, 6),
        yield* bots.messagesAfter(scout.id, 100),
        yield* bots.messagesAfter(scout.id, 110, 50),
      ] as const;
    }),
  );
  const range = (messages: typeof lastPage) => [
    messages.at(0)?.sequence,
    messages.at(-1)?.sequence,
  ];

  expect(range(lastPage)).toEqual([71, 120]);
  expect(range(pageBefore)).toEqual([21, 70]);
  expect(range(fewBefore)).toEqual([35, 39]);
  expect(range(fewAfter)).toEqual([40, 45]);
  expect(range(afterToTheEnd)).toEqual([101, 120]);
  expect(range(pastTheEnd)).toEqual([111, 120]);
});

test("a message keeps the id that the client made for it", async () => {
  const id = crypto.randomUUID();
  const [stored, replayed] = await run(
    Effect.gen(function* () {
      const bots = yield* BotRepository;
      const scout = yield* bots.create(newScout);
      const stored = yield* bots.appendMessage(scout.id, "user", "hi", [], [], id);

      return [stored, yield* bots.messagesAfter(scout.id, 0)] as const;
    }),
  );

  expect(stored?.id).toBe(id);
  expect(replayed.map((message) => message.id)).toEqual([id]);
});

test("a message id that exists already stores nothing, also in the thread of another bot", async () => {
  const id = crypto.randomUUID();
  const [again, inOtherThread, scoutMessages, atlasMessages] = await run(
    Effect.gen(function* () {
      const bots = yield* BotRepository;
      const scout = yield* bots.create(newScout);
      const atlas = yield* bots.create(newAtlas);
      yield* bots.appendMessage(scout.id, "user", "hi", [], [], id);

      return [
        yield* bots.appendMessage(scout.id, "user", "hi", [], [], id),
        yield* bots.appendMessage(atlas.id, "user", "hi", [], [], id),
        yield* bots.messagesAfter(scout.id, 0),
        yield* bots.messagesAfter(atlas.id, 0),
      ] as const;
    }),
  );

  expect([again, inOtherThread]).toEqual([undefined, undefined]);
  expect(scoutMessages.map((message) => message.id)).toEqual([id]);
  expect(atlasMessages).toEqual([]);
});

test("the message search finds word starts in conversation messages only, and forgets a deleted bot", async () => {
  const [found, afterDelete] = await run(
    Effect.gen(function* () {
      const bots = yield* BotRepository;
      const scout = yield* bots.create(newScout);
      const atlas = yield* bots.create(newAtlas);

      yield* bots.appendMessage(scout.id, "assistant", "Engine warnings are gone.");
      yield* bots.appendMessage(scout.id, "settings", "Engine settings changed");
      yield* bots.appendMessage(atlas.id, "user", 'Check the "engine" again');
      yield* bots.appendMessage(atlas.id, "user", "Nothing here");
      const found = yield* bots.searchMessages('ENG "', 10);

      yield* bots.remove(atlas);

      return [found, yield* bots.searchMessages("eng", 10)] as const;
    }),
  );

  expect(found.map((hit) => hit.text).toSorted()).toEqual([
    'Check the "engine" again',
    "Engine warnings are gone.",
  ]);
  expect(afterDelete.map((hit) => [hit.text, hit.sequence])).toEqual([
    ["Engine warnings are gone.", 1],
  ]);
});

test("the message search returns compact snippets around the match instead of multi-KB messages", async () => {
  const filler = "background log line without the searched word\n".repeat(200);
  const multiLine = `${filler}## **Deploy** the release artifact today\n${filler}`;
  const singleLine = `${"word ".repeat(800)}needle in a giant single-line payload ${"tail ".repeat(800)}`;

  const [multiHits, singleHits] = await run(
    Effect.gen(function* () {
      const bots = yield* BotRepository;
      const scout = yield* bots.create(newScout);

      yield* bots.appendMessage(scout.id, "assistant", multiLine);
      yield* bots.appendMessage(scout.id, "assistant", singleLine);

      return [
        yield* bots.searchMessages("deploy", 10),
        yield* bots.searchMessages("needle", 10),
      ] as const;
    }),
  );

  expect(multiHits).toHaveLength(1);
  expect(multiHits[0]!.text).toBe("## **Deploy** the release artifact today");
  expect(multiHits[0]!.text.length).toBeLessThanOrEqual(280);

  expect(singleHits).toHaveLength(1);
  expect(singleHits[0]!.text).toContain("needle in a giant single-line payload");
  expect(singleHits[0]!.text.startsWith("…")).toBe(true);
  expect(singleHits[0]!.text.endsWith("…")).toBe(true);
  expect(singleHits[0]!.text.length).toBeLessThanOrEqual(280);

  // Keep enough context before the match so client-side matchLine does not produce a double ellipsis.
  expect(searchSnippet(singleLine, "needle").indexOf("needle")).toBeGreaterThan(36);
});

test("a search snippet prefers the line with the first word of the query, which the client highlights", () => {
  const filler = "background log line without the searched words\n".repeat(10);
  const text = `${filler}alpha planning session\nbeta shipped the fix`;

  expect(searchSnippet(text, "beta alpha")).toBe("beta shipped the fix");

  // A long line keeps the first word in view, although another word comes earlier.
  const longLine = `alpha ${"word ".repeat(100)}beta shipped the fix`;
  expect(searchSnippet(`${longLine}\ngamma`, "beta gamma")).toContain("beta shipped the fix");
});

test("a trace keeps its steps, and the bot list shows the last message before it", async () => {
  const [messages, bot] = await run(
    Effect.gen(function* () {
      const bots = yield* BotRepository;
      const scout = yield* bots.create(newScout);

      yield* bots.appendMessage(scout.id, "assistant", "On it.");
      yield* bots.appendMessage(
        scout.id,
        "trace",
        "",
        [],
        [{ id: "tool-1", title: "Read the log", status: "done" }],
      );

      return [yield* bots.messagesAfter(scout.id, 0), yield* bots.find(scout.id)] as const;
    }),
  );

  expect(messages.at(-1)?.steps).toEqual([{ id: "tool-1", title: "Read the log", status: "done" }]);
  expect(bot?.lastMessageText).toBe("On it.");
});

test("an update changes only the given fields", async () => {
  const bot = await run(
    Effect.gen(function* () {
      const bots = yield* BotRepository;
      const created = yield* bots.create(newScout);
      yield* bots.update(created.id, { color: "purple" });
      yield* bots.update(created.id, { shape: "puddle" });

      return yield* bots.find(created.id);
    }),
  );

  expect([bot?.name, bot?.color, bot?.shape]).toEqual(["Scout", "purple", "puddle"]);
});

test("a move to a project with another directory forgets the session, and a move without a directory change keeps it", async () => {
  const sessions = await run(
    Effect.gen(function* () {
      const bots = yield* BotRepository;
      const sql = yield* SqlClient.SqlClient;
      const bot = yield* bots.create(newScout);
      yield* sql`INSERT INTO projects (id, name, directory, created_at) VALUES ('plain', 'Plain', NULL, 0), ('repo', 'Repo', '/srv/repo', 0)`;

      yield* bots.setSdkSessionId(bot.id, "session-1");
      yield* bots.setProject(bot.id, "plain");
      const afterPlainMove = (yield* bots.find(bot.id))?.sdkSessionId;

      yield* bots.setProject(bot.id, "repo");
      const afterDirectoryMove = (yield* bots.find(bot.id))?.sdkSessionId;

      return [afterPlainMove, afterDirectoryMove];
    }).pipe(Effect.orDie),
  );

  expect(sessions).toEqual(["session-1", null]);
});

test("the bot list shows the time of the newest message of a bot", async () => {
  const bot = await run(
    Effect.gen(function* () {
      const bots = yield* BotRepository;
      const sql = yield* SqlClient.SqlClient;
      const created = yield* bots.create(newScout);
      const first = yield* bots.appendMessage(created.id, "user", "one");
      const newest = yield* bots.appendMessage(created.id, "assistant", "two");
      // The newest message is the last in sequence, also when a clock change gives it an older time.
      yield* sql`UPDATE messages SET created_at = 200 WHERE id = ${first!.id}`;
      yield* sql`UPDATE messages SET created_at = 100 WHERE id = ${newest!.id}`;

      return yield* bots.find(created.id);
    }).pipe(Effect.orDie),
  );

  expect(bot?.lastMessageAt).toBe(100);
});

test("the stored session id comes back, so a restart resumes the same session", async () => {
  const bot = await run(
    Effect.gen(function* () {
      const bots = yield* BotRepository;
      const created = yield* bots.create(newScout);
      yield* bots.setSdkSessionId(created.id, "session-1");

      return yield* bots.find(created.id);
    }),
  );

  expect(bot?.sdkSessionId).toBe("session-1");
});

test("the unread mark comes back until the operator clears it", async () => {
  const marks = await run(
    Effect.gen(function* () {
      const bots = yield* BotRepository;
      const bot = yield* bots.create(newScout);
      const initial = (yield* bots.find(bot.id))?.unread;

      yield* bots.setUnread(bot.id, true);
      const marked = (yield* bots.find(bot.id))?.unread;

      yield* bots.setUnread(bot.id, false);
      const cleared = (yield* bots.find(bot.id))?.unread;

      return [initial, marked, cleared];
    }),
  );

  expect(marks).toEqual([false, true, false]);
});

test("the clones of a bot move with it, and a bot without that link stays", async () => {
  const projects = await run(
    Effect.gen(function* () {
      const bots = yield* BotRepository;
      const sql = yield* SqlClient.SqlClient;
      yield* sql`INSERT INTO projects (id, name, directory, created_at) VALUES ('site', 'Site', NULL, 0)`;
      const scout = yield* bots.create(newScout);
      yield* bots.create({ ...newScout, name: "Scout clone", clonedFrom: scout.id });
      yield* bots.create(newAtlas);

      yield* bots.setProject(scout.id, "site");

      return Object.fromEntries((yield* bots.list).map((bot) => [bot.name, bot.projectId]));
    }).pipe(Effect.orDie),
  );

  expect(projects).toEqual({ Scout: "site", "Scout clone": "site", Atlas: null });
});

test("a removed bot leaves no rows and no notes directory, and the other bots stay", async () => {
  const [scout, remaining, orphanRows] = await run(
    Effect.gen(function* () {
      const bots = yield* BotRepository;
      const sql = yield* SqlClient.SqlClient;
      const scout = yield* bots.create(newScout);
      yield* bots.create(newAtlas);
      yield* bots.appendMessage(scout.id, "user", "one");
      yield* sql`INSERT INTO schedules (id, bot_id, cron, prompt, next_run_at) VALUES ('daily', ${scout.id}, '0 8 * * *', 'Report', 0)`;

      yield* bots.remove(scout);

      const counts = yield* sql<{ count: number }>`
        SELECT (SELECT COUNT(*) FROM messages) + (SELECT COUNT(*) FROM schedules) AS count
      `;

      return [scout, (yield* bots.list).map((bot) => bot.name), counts[0]?.count] as const;
    }).pipe(Effect.orDie),
  );

  expect(existsSync(scout.workingDirectory)).toBe(false);
  expect(remaining).toEqual(["Atlas"]);
  expect(orphanRows).toBe(0);
});

test("the operator's order holds, a new bot comes last, and a bot that joins a group goes to its end", async () => {
  const [reordered, afterJoin] = await run(
    Effect.gen(function* () {
      const bots = yield* BotRepository;
      const sql = yield* SqlClient.SqlClient;
      yield* sql`INSERT INTO projects (id, name, directory, created_at) VALUES ('site', 'Site', NULL, 0)`;
      const scout = yield* bots.create(newScout);
      const atlas = yield* bots.create(newAtlas);
      const nova = yield* bots.create({ ...newScout, name: "Nova" });
      const names = Effect.map(bots.list, (list) =>
        list.filter((bot) => bot.projectId === null).map((bot) => bot.name),
      );

      yield* bots.reorder([nova.id, scout.id, atlas.id]);
      yield* bots.create({ ...newScout, name: "Late" });
      const reordered = yield* names;

      yield* bots.setProject(nova.id, "site");
      yield* bots.setProject(nova.id, null);

      return [reordered, yield* names] as const;
    }).pipe(Effect.orDie),
  );

  expect(reordered).toEqual(["Nova", "Scout", "Atlas", "Late"]);
  expect(afterJoin).toEqual(["Scout", "Atlas", "Late", "Nova"]);
});

test("a pinned bot keeps its project and goes after the other pinned bots", async () => {
  const [pinned, unpinned] = await run(
    Effect.gen(function* () {
      const bots = yield* BotRepository;
      const sql = yield* SqlClient.SqlClient;
      yield* sql`INSERT INTO projects (id, name, directory, created_at) VALUES ('site', 'Site', NULL, 0)`;
      const scout = yield* bots.create({ ...newScout, projectId: "site" });
      const atlas = yield* bots.create(newAtlas);
      const pins = Effect.map(bots.list, (list) =>
        list.filter((bot) => bot.pinned).map((bot) => [bot.name, bot.projectId]),
      );

      yield* bots.setPinned(atlas.id, true);
      yield* bots.setPinned(scout.id, true);
      const pinned = yield* pins;

      yield* bots.setPinned(atlas.id, false);

      return [pinned, yield* pins] as const;
    }).pipe(Effect.orDie),
  );

  expect(pinned).toEqual([
    ["Atlas", null],
    ["Scout", "site"],
  ]);
  expect(unpinned).toEqual([["Scout", "site"]]);
});

test("a bot creates a full teammate in its current project, with a look that no other bot there has", async () => {
  const { created, strong } = await run(
    Effect.gen(function* () {
      const bots = yield* BotRepository;
      const sql = yield* SqlClient.SqlClient;
      yield* sql`INSERT INTO projects (id, name, directory, created_at) VALUES ('site', 'Site', NULL, 0)`;
      const scout = yield* bots.create(newScout);
      yield* bots.setProject(scout.id, "site");

      return {
        created: yield* createTeammate(bots, scout.id, { name: "QA", instructions: "Test it." }),
        strong: yield* createTeammate(bots, scout.id, {
          name: "Judge",
          instructions: "",
          model: "fable",
          muted: true,
        }),
      };
    }).pipe(Effect.orDie),
  );

  // Without a parent and an orchestrator, the bot is no clone, so delete_bot refuses it.
  expect(created).toMatchObject({
    name: "QA",
    instructions: "Test it.",
    model: "opus",
    projectId: "site",
    clonedFrom: null,
    orchestratedBy: null,
    muted: false,
  });
  expect(strong).toMatchObject({ model: "fable", muted: true });

  const looks = [newScout, created, strong].map((bot) =>
    typeof bot === "string" ? bot : bot.color + bot.shape,
  );
  expect(new Set(looks).size).toBe(3);
});

test("a teammate cannot take a name of the project, but can take one from another project", async () => {
  const { taken, free, names } = await run(
    Effect.gen(function* () {
      const bots = yield* BotRepository;
      const sql = yield* SqlClient.SqlClient;
      yield* sql`INSERT INTO projects (id, name, directory, created_at) VALUES ('site', 'Site', NULL, 0)`;
      const scout = yield* bots.create(newScout);
      yield* bots.create({ ...newAtlas, projectId: "site" });
      const taken = yield* createTeammate(bots, scout.id, { name: "scout", instructions: "" });
      const free = yield* createTeammate(bots, scout.id, { name: "Atlas", instructions: "" });

      return { taken, free, names: (yield* bots.list).map((bot) => bot.name) };
    }).pipe(Effect.orDie),
  );

  expect(taken).toBe("Another bot in your project is called scout already. Pick another name.");
  expect(free).toMatchObject({ name: "Atlas", projectId: null });
  expect(names).toEqual(["Scout", "Atlas", "Atlas"]);
});

test("a clone cannot create a teammate", async () => {
  const { refused, count } = await run(
    Effect.gen(function* () {
      const bots = yield* BotRepository;
      const scout = yield* bots.create(newScout);
      const clone = yield* bots.create({ ...newScout, name: "Clone", clonedFrom: scout.id });
      const refused = yield* createTeammate(bots, clone.id, { name: "QA", instructions: "" });

      return { refused, count: (yield* bots.list).length };
    }),
  );

  expect(refused).toBe("A clone cannot create bots. Ask your orchestrator instead.");
  expect(count).toBe(2);
});

test("an unseen turn leaves a muted bot and its clones read, until the operator unmutes the bot", async () => {
  const { whileMuted, afterUnmute } = await run(
    Effect.gen(function* () {
      const bots = yield* BotRepository;
      const scout = yield* bots.create({ ...newScout, muted: true });
      const clone = yield* bots.create({ ...newScout, name: "Clone", clonedFrom: scout.id });
      const atlas = yield* bots.create(newAtlas);
      const endTurns = Effect.forEach([scout, clone, atlas], (bot) => bots.markUnseenTurn(bot.id));
      const states = Effect.map(bots.list, (list) =>
        list.map((bot) => [bot.name, bot.muted, bot.unread]),
      );

      yield* endTurns;
      const whileMuted = yield* states;

      yield* bots.setMuted(scout.id, false);
      yield* endTurns;

      return { whileMuted, afterUnmute: yield* states };
    }),
  );

  expect(whileMuted).toEqual([
    ["Scout", true, false],
    ["Clone", true, false],
    ["Atlas", false, true],
  ]);
  expect(afterUnmute).toEqual([
    ["Scout", false, true],
    ["Clone", false, true],
    ["Atlas", false, true],
  ]);
});

test("a reply keeps its target, and a bot finds only the messages of its own thread", async () => {
  const { stored, plain, found, foreign } = await run(
    Effect.gen(function* () {
      const bots = yield* BotRepository;
      const scout = yield* bots.create(newScout);
      const atlas = yield* bots.create(newAtlas);
      const target = { id: "m1", text: "Wait an hour" };
      yield* bots.appendMessage(scout.id, "assistant", target.text, [], [], target.id);
      yield* bots.appendMessage(scout.id, "user", "Why?", [], [], "m2", target);
      const [plain, stored] = yield* bots.messagesAfter(scout.id, 0);

      return {
        stored,
        plain,
        found: yield* bots.findMessage(scout.id, target.id),
        foreign: yield* bots.findMessage(atlas.id, target.id),
      };
    }),
  );

  expect(stored?.replyTo).toEqual({ id: "m1", text: "Wait an hour" });
  expect(plain).not.toHaveProperty("replyTo");
  expect(found?.text).toBe("Wait an hour");
  expect(foreign).toBeUndefined();
});
