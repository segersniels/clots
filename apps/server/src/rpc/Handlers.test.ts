import { ClotsRpcs } from "@clots/contracts";
import { SqliteClient } from "@effect/sql-sqlite-bun";
import { expect, test } from "bun:test";
import { Effect, Fiber, Layer, PubSub, Stream } from "effect";
import { RpcTest } from "effect/rpc";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { BotRepository } from "../bots/BotRepository.ts";
import { BotSessions } from "../bots/BotSessions.ts";
import { Peers } from "../bots/Peers.ts";
import { ClotsConfig } from "../config.ts";
import { MigrationsLayer } from "../persistence/Migrations.ts";
import { ProjectRepository } from "../projects/ProjectRepository.ts";
import { PushDevices } from "../push/PushDevices.ts";
import { ScheduleRepository } from "../schedules/ScheduleRepository.ts";
import { Sidecar } from "../sidecar/Sidecar.ts";
import { HandlersLayer, plainStatusLine } from "./Handlers.ts";

/** Builds the services of a server with an empty database, or with the database file of an earlier run. */
const makeServices = (
  filename = ":memory:",
  home = mkdtempSync(join(tmpdir(), "clots-test-")),
  claudePath = "claude",
) => {
  const config = Layer.succeed(ClotsConfig, {
    home,
    port: 0,
    claudePath,
    webRoot: undefined,
    webDevPort: undefined,
    tailnet: false,
  });

  return BotSessions.layer.pipe(
    Layer.provideMerge(
      Layer.mergeAll(
        BotRepository.layer,
        ProjectRepository.layer,
        ScheduleRepository.layer,
        PushDevices.layer,
        Layer.mock(Sidecar, { status: Effect.succeed({ state: "off" as const }) }),
        Layer.mock(Peers, { ownName: "test", bots: () => [], links: () => [] }),
      ),
    ),
    Layer.provide(MigrationsLayer),
    Layer.provide(SqliteClient.layer({ filename })),
    Layer.provideMerge(config),
  );
};

test("a clone does not move on its own, and the move of its bot takes it along", async () => {
  const program = Effect.gen(function* () {
    const bots = yield* BotRepository;
    const projects = yield* ProjectRepository;
    const rpc = yield* RpcTest.makeClient(ClotsRpcs);
    const site = yield* projects.create("Site", null);
    const scout = yield* bots.create({
      name: "Scout",
      instructions: "",
      color: "blue",
      shape: "drop",
    });
    const clone = yield* bots.create({ ...scout, name: "Scout clone", clonedFrom: scout.id });
    const projectIds = Effect.map(bots.list, (list) => list.map((bot) => bot.projectId));

    const refusal = yield* Effect.flip(rpc.SetBotProject({ botId: clone.id, projectId: site.id }));
    const afterRefusal = yield* projectIds;
    yield* rpc.SetBotProject({ botId: scout.id, projectId: site.id });
    const afterMove = yield* projectIds;

    return { siteId: site.id, refusal, afterRefusal, afterMove };
  });

  const { siteId, refusal, afterRefusal, afterMove } = await Effect.runPromise(
    program.pipe(
      Effect.scoped,
      Effect.provide(HandlersLayer.pipe(Layer.provideMerge(makeServices()))),
    ),
  );

  expect(refusal._tag).toBe("CloneIsReadOnly");
  expect(afterRefusal).toEqual([null, null]);
  expect(afterMove).toEqual([siteId, siteId]);
});

test("only a focused view counts as the operator who looks at the conversation", async () => {
  const program = Effect.gen(function* () {
    const bots = yield* BotRepository;
    const sessions = yield* BotSessions;
    const rpc = yield* RpcTest.makeClient(ClotsRpcs);
    const scout = yield* bots.create({
      name: "Scout",
      instructions: "",
      color: "blue",
      shape: "drop",
    });
    const view = (focused?: boolean) =>
      Effect.forkScoped(Stream.runDrain(rpc.ViewBot({ botId: scout.id, focused })));

    yield* view();
    yield* Effect.sleep("20 millis");
    const inBackground = sessions.hasFocus(scout.id);

    const focusedView = yield* view(true);
    yield* Effect.sleep("20 millis");
    const inFront = sessions.hasFocus(scout.id);

    yield* Fiber.interrupt(focusedView);
    yield* Effect.sleep("20 millis");
    const afterBlur = sessions.hasFocus(scout.id);

    return { inBackground, inFront, afterBlur };
  });

  const focus = await Effect.runPromise(
    program.pipe(
      Effect.scoped,
      Effect.provide(HandlersLayer.pipe(Layer.provideMerge(makeServices()))),
    ),
  );

  expect(focus).toEqual({ inBackground: false, inFront: true, afterBlur: false });
});

test("a linked server's project bot reaches only the project with its name, and its Personal bot reaches all", async () => {
  const delivered: Array<string> = [];

  // The real sessions would start Claude for an accepted message.
  const recorder: Partial<BotSessions["Service"]> = {
    send: (bot, _role, text) => Effect.sync(() => void delivered.push(`${bot.name}: ${text}`)),
  };
  const sessions = Layer.succeed(BotSessions, recorder as BotSessions["Service"]);
  const program = Effect.gen(function* () {
    const bots = yield* BotRepository;
    const projects = yield* ProjectRepository;
    const rpc = yield* RpcTest.makeClient(ClotsRpcs);
    const site = yield* projects.create("Site", null);
    const look = { instructions: "", color: "blue", shape: "drop" } as const;
    const scout = yield* bots.create({ ...look, name: "Scout", projectId: site.id });
    const helper = yield* bots.create({ ...look, name: "Helper" });
    const deliver = (bot: typeof scout, project: string | null) =>
      rpc.DeliverBotMessage({
        botId: bot.id,
        from: { id: scout.id, name: "Writer", server: "mbp", project },
        text: `from ${project}`,
      });

    yield* deliver(scout, "Site");
    yield* deliver(scout, null);
    yield* deliver(helper, null);
    const toOtherProject = yield* Effect.flip(deliver(scout, "Blog"));
    const toPersonal = yield* Effect.flip(deliver(helper, "Site"));

    return [toOtherProject._tag, toPersonal._tag];
  });

  const refusals = await Effect.runPromise(
    program.pipe(
      Effect.scoped,
      Effect.provide(
        HandlersLayer.pipe(Layer.provideMerge(sessions), Layer.provideMerge(makeServices())),
      ),
    ),
  );

  expect(refusals).toEqual(["BotNotFound", "BotNotFound"]);
  expect(delivered).toEqual([
    "Scout: @Writer (on mbp): from Site",
    "Scout: @Writer (on mbp): from null",
    "Helper: @Writer (on mbp): from null",
  ]);
});

test("a project name is stored without spaces around it, so same-name projects merge", async () => {
  const program = Effect.gen(function* () {
    const rpc = yield* RpcTest.makeClient(ClotsRpcs);
    const created = yield* rpc.CreateProject({ name: " Site ", directory: null });
    const other = yield* rpc.CreateProject({ name: "Blog", directory: null });
    yield* rpc.RenameProject({ projectId: other.id, name: "  Notes\t" });
    const projects = yield* ProjectRepository;
    const list = yield* projects.list;

    return { created: created.name, names: list.projects.map((project) => project.name) };
  });

  const result = await Effect.runPromise(
    program.pipe(
      Effect.scoped,
      Effect.provide(HandlersLayer.pipe(Layer.provideMerge(makeServices()))),
    ),
  );

  expect(result).toEqual({ created: "Site", names: ["Site", "Notes"] });
});

test("a project directory changes, clears, and refuses a folder that does not exist", async () => {
  const folder = mkdtempSync(join(tmpdir(), "clots-project-"));
  const program = Effect.gen(function* () {
    const bots = yield* BotRepository;
    const projects = yield* ProjectRepository;
    const rpc = yield* RpcTest.makeClient(ClotsRpcs);
    const site = yield* rpc.CreateProject({ name: "Site", directory: null });
    const scout = yield* bots.create({
      name: "Scout",
      instructions: "",
      color: "blue",
      shape: "drop",
      projectId: site.id,
    });
    yield* bots.setSdkSessionId(scout.id, "session-1");
    const directoryOf = projects.list.pipe(
      Effect.map((list) => list.projects.find((project) => project.id === site.id)?.directory),
    );

    yield* rpc.SetProjectDirectory({ projectId: site.id, directory: folder });
    const changed = yield* directoryOf;
    const session = (yield* bots.find(scout.id))?.sdkSessionId;
    const missing = yield* Effect.flip(
      rpc.SetProjectDirectory({ projectId: site.id, directory: join(folder, "missing") }),
    );
    const afterMissing = yield* directoryOf;
    yield* rpc.SetProjectDirectory({ projectId: site.id, directory: null });
    const cleared = yield* directoryOf;

    return { changed, session, missing: missing._tag, afterMissing, cleared };
  });

  const result = await Effect.runPromise(
    program.pipe(
      Effect.scoped,
      Effect.provide(HandlersLayer.pipe(Layer.provideMerge(makeServices()))),
    ),
  );

  expect(result).toEqual({
    changed: folder,
    session: null,
    missing: "ProjectDirectoryNotFound",
    afterMissing: folder,
    cleared: null,
  });
});

test("a session that a restart stopped sends no notification when the server starts again", async () => {
  const home = mkdtempSync(join(tmpdir(), "clots-test-"));
  const filename = join(home, "clots.db");

  // The first server leaves a session open, as a server that an update ends does.
  const botId = await Effect.runPromise(
    Effect.gen(function* () {
      const bots = yield* BotRepository;
      const bot = yield* bots.create({
        name: "Scout",
        instructions: "",
        color: "blue",
        shape: "drop",
      });
      // The process of a session that the service stopped with the server.
      yield* bots.setClaudePid(bot.id, 2 ** 22 + 1);

      return bot.id;
    }).pipe(Effect.scoped, Effect.provide(makeServices(filename, home))),
  );

  const result = await Effect.runPromise(
    Effect.gen(function* () {
      const bots = yield* BotRepository;
      const sessions = yield* BotSessions;
      yield* Effect.sleep("200 millis");

      return {
        turnEndedAt: sessions.turnEndedAt(botId),
        status: sessions.live(botId).status,
        pid: (yield* bots.find(botId))?.claudePid,
      };
    }).pipe(Effect.scoped, Effect.provide(makeServices(filename, home))),
  );

  // Without a turn end or a wait, botsToNotify finds nothing to push.
  expect(result).toEqual({ turnEndedAt: undefined, status: "idle", pid: null });
});

test("a bot goes on with its cut-off work after a restart, but not after too many in a row", async () => {
  const home = mkdtempSync(join(tmpdir(), "clots-test-"));
  const filename = join(home, "clots.db");
  const received = join(home, "received.txt");
  const claudePath = join(home, "claude");

  // Stands in for Claude Code: it only keeps what it receives.
  writeFileSync(claudePath, `#!/bin/sh\nexec cat >> "${received}"\n`, { mode: 0o755 });

  const startBot = (name: string, restarts: number | null) =>
    Effect.gen(function* () {
      const bots = yield* BotRepository;
      const bot = yield* bots.create({ name, instructions: "", color: "blue", shape: "drop" });
      const message = yield* bots.appendMessage(bot.id, "user", `Publish for ${name}`);
      if (restarts !== null) {
        yield* bots.setUnfinishedWork(bot.id, {
          turn: true,
          messages: [message?.id ?? ""],
          tasks: [`shell: Watch for ${name}`],
          wakeUps: [],
          restarts,
        });
      }

      return bot.id;
    });

  const botIds = await Effect.runPromise(
    Effect.all([startBot("Cut", 0), startBot("Idle", null), startBot("Looping", 3)]).pipe(
      Effect.scoped,
      Effect.provide(makeServices(filename, home)),
    ),
  );

  const result = await Effect.runPromise(
    Effect.gen(function* () {
      const bots = yield* BotRepository;
      const sessions = yield* BotSessions;
      while (!existsSync(received) || !readFileSync(received, "utf8").includes("Publish for Cut")) {
        yield* Effect.sleep("20 millis");
      }

      const list = yield* bots.list;

      return {
        statuses: botIds.map((id) => sessions.live(id).status),
        lastMessages: list.map((bot) => bot.lastMessageText),
        restarts: list.map((bot) => bot.unfinishedWork?.restarts),
      };
    }).pipe(Effect.scoped, Effect.provide(makeServices(filename, home, claudePath))),
  );

  const prompts = readFileSync(received, "utf8");
  expect(prompts).toContain("> Publish for Cut");
  expect(prompts).toContain("- shell: Watch for Cut");
  expect(prompts).not.toContain("Idle");
  expect(prompts).not.toContain("Looping");
  expect(result.statuses).toEqual(["working", "idle", "idle"]);
  expect(result.restarts).toEqual([1, undefined, undefined]);
  expect(result.lastMessages[2]).toContain("Send a message to go on.");
}, 10_000);

test("a status line shows plain text, with a link shown by its text", () => {
  expect(plainStatusLine("## Done\n\nI **fixed** `it`.")).toBe("Done I fixed it.");
  expect(plainStatusLine("_Now_ `send_bot_message` works")).toBe("Now send_bot_message works");
  expect(
    plainStatusLine(
      "[#12](https://github.com/a/b/pull/12) [#12 src/a.ts:3](https://github.com/a/b/pull/12/files#diff-x) why?",
    ),
  ).toBe("#12 #12 a.ts:3 why?");
});

test("WatchBots suppresses duplicate snapshots, coalesces rapid bursts, and skips no-op SetBotUnread", async () => {
  const result = await Effect.runPromise(
    Effect.gen(function* () {
      const bots = yield* BotRepository;
      const sessions = yield* BotSessions;
      const rpc = yield* RpcTest.makeClient(ClotsRpcs);
      const scout = yield* bots.create({
        name: "Scout",
        instructions: "",
        color: "blue",
        shape: "drop",
      });
      yield* bots.appendMessage(scout.id, "user", "hello");

      const emissions: Array<ReadonlyArray<{ readonly name: string; readonly unread: boolean }>> =
        [];
      let statusTicks = 0;
      yield* Stream.fromPubSub(sessions.statusChanges).pipe(
        Stream.runForEach(() => Effect.sync(() => void (statusTicks += 1))),
        Effect.forkScoped,
      );
      yield* rpc.WatchBots().pipe(
        Stream.runForEach((list) =>
          Effect.sync(() => {
            emissions.push(list.map(({ name, unread }) => ({ name, unread })));
          }),
        ),
        Effect.forkScoped,
      );

      yield* Effect.sleep("50 millis");
      const afterInitial = emissions.length;

      // Marking an already-read bot as read is a no-op and publishes nothing.
      yield* rpc.SetBotUnread({ botId: scout.id, unread: false });
      yield* PubSub.publish(sessions.statusChanges, undefined);
      yield* Effect.sleep("80 millis");
      const afterNoOps = emissions.length;
      const ticksAfterNoOps = statusTicks;

      // UpdateBot with a settings divider fires statusChanges once, and a rapid burst coalesces into one snapshot.
      yield* rpc.UpdateBot({ botId: scout.id, name: "Scout v2" });
      const ticksAfterUpdate = statusTicks;
      yield* rpc.SetBotUnread({ botId: scout.id, unread: true });
      yield* Effect.sleep("80 millis");

      return {
        afterInitial,
        afterNoOps,
        ticksAfterNoOps,
        ticksAfterUpdate,
        emissions,
      };
    }).pipe(Effect.scoped, Effect.provide(HandlersLayer.pipe(Layer.provideMerge(makeServices())))),
  );

  expect(result.afterInitial).toBe(1);
  expect(result.afterNoOps).toBe(1);
  // Only the manual PubSub.publish fired; SetBotUnread(false) fired nothing.
  expect(result.ticksAfterNoOps).toBe(1);
  // UpdateBot added exactly one statusChanges event even though noteSettingsChange wrote a settings divider.
  expect(result.ticksAfterUpdate).toBe(2);
  // The rapid UpdateBot + SetBotUnread burst coalesced into one single follow-up WatchBots snapshot.
  expect(result.emissions).toEqual([
    [{ name: "Scout", unread: false }],
    [{ name: "Scout v2", unread: true }],
  ]);
});

test("WatchSkills ignores events for other bots and suppresses duplicate skill lists", async () => {
  const emissions = await Effect.runPromise(
    Effect.gen(function* () {
      const bots = yield* BotRepository;
      const sessions = yield* BotSessions;
      const rpc = yield* RpcTest.makeClient(ClotsRpcs);
      const scout = yield* bots.create({
        name: "Scout",
        instructions: "",
        color: "blue",
        shape: "drop",
      });
      const atlas = yield* bots.create({
        name: "Atlas",
        instructions: "",
        color: "blue",
        shape: "drop",
      });
      // Seed a skill so WatchSkills does not fork a real claude process via loadSkills.
      yield* bots.setSkills(scout.id, [{ name: "deploy", description: "Deploy the app" }]);

      const seen: Array<ReadonlyArray<string>> = [];
      yield* rpc.WatchSkills({ botId: scout.id }).pipe(
        Stream.runForEach((list) =>
          Effect.sync(() => void seen.push(list.map((skill) => skill.name))),
        ),
        Effect.forkScoped,
      );

      yield* Effect.sleep("40 millis");

      // Changes to Atlas must not wake Scout's watcher.
      yield* bots.setSkills(atlas.id, [{ name: "triage", description: "Triage bugs" }]);
      yield* PubSub.publish(sessions.skillChanges, atlas.id);
      yield* Effect.sleep("40 millis");

      // Re-publishing Scout's identical skill list must be deduplicated.
      yield* PubSub.publish(sessions.skillChanges, scout.id);
      yield* Effect.sleep("40 millis");

      // A genuine skill change for Scout must come through.
      yield* bots.setSkills(scout.id, [
        { name: "deploy", description: "Deploy the app" },
        { name: "review", description: "Review a PR" },
      ]);
      yield* PubSub.publish(sessions.skillChanges, scout.id);
      yield* Effect.sleep("40 millis");

      return seen;
    }).pipe(Effect.scoped, Effect.provide(HandlersLayer.pipe(Layer.provideMerge(makeServices())))),
  );

  expect(emissions).toEqual([["deploy"], ["deploy", "review"]]);
});

test("WatchSchedules ignores other bots, notifies runner clones, and suppresses duplicates", async () => {
  const result = await Effect.runPromise(
    Effect.gen(function* () {
      const bots = yield* BotRepository;
      const schedules = yield* ScheduleRepository;
      const rpc = yield* RpcTest.makeClient(ClotsRpcs);
      const scout = yield* bots.create({
        name: "Scout",
        instructions: "",
        color: "blue",
        shape: "drop",
      });
      const atlas = yield* bots.create({
        name: "Atlas",
        instructions: "",
        color: "blue",
        shape: "drop",
      });
      const runner = yield* bots.create({
        name: "Scout routine",
        instructions: "",
        color: "blue",
        shape: "drop",
        clonedFrom: scout.id,
      });

      const scoutSeen: Array<ReadonlyArray<string>> = [];
      const runnerSeen: Array<ReadonlyArray<string>> = [];
      yield* rpc.WatchSchedules({ botId: scout.id }).pipe(
        Stream.runForEach((list) =>
          Effect.sync(() => void scoutSeen.push(list.map((each) => each.prompt))),
        ),
        Effect.forkScoped,
      );
      yield* rpc.WatchSchedules({ botId: runner.id }).pipe(
        Stream.runForEach((list) =>
          Effect.sync(() => void runnerSeen.push(list.map((each) => each.prompt))),
        ),
        Effect.forkScoped,
      );

      yield* Effect.sleep("40 millis");

      // A schedule for Atlas must not wake Scout or its runner.
      yield* schedules.create(atlas.id, "0 9 * * *", "Atlas brief", 100, "here");
      yield* Effect.sleep("40 millis");

      // A schedule for Scout wakes Scout, and setting its runner wakes the runner clone too.
      const created = yield* schedules.create(scout.id, "0 8 * * *", "Scout brief", 200, "clone");
      yield* Effect.sleep("40 millis");
      // Writing identical values again must not emit a duplicate snapshot.
      yield* schedules.setPaused(created.id, false);
      yield* Effect.sleep("40 millis");

      yield* schedules.setPlace(created.id, "clone", runner.id);
      yield* Effect.sleep("40 millis");

      return { scoutSeen, runnerSeen };
    }).pipe(Effect.scoped, Effect.provide(HandlersLayer.pipe(Layer.provideMerge(makeServices())))),
  );

  // Scout got initial [], then ["Scout brief"], then the setPlace update (runnerId changed), with no duplicate from setPaused(false) or Atlas.
  expect(result.scoutSeen).toEqual([[], ["Scout brief"], ["Scout brief"]]);
  // Runner clone got initial [], then ["Scout brief"] once assigned as runner.
  expect(result.runnerSeen).toEqual([[], ["Scout brief"]]);
});

test("WatchServer advertises pullRequestSummaries support", async () => {
  const info = await Effect.runPromise(
    Effect.gen(function* () {
      const rpc = yield* RpcTest.makeClient(ClotsRpcs);
      const first = yield* Stream.runHead(Stream.take(rpc.WatchServer(), 1));

      return first;
    }).pipe(Effect.scoped, Effect.provide(HandlersLayer.pipe(Layer.provideMerge(makeServices())))),
  );

  expect(info._tag).toBe("Some");
  if (info._tag === "Some") {
    expect(info.value.pullRequestSummaries).toBe(true);
  }
});
