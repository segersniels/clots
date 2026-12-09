import { ClotsRpcs } from "@clots/contracts";
import { SqliteClient } from "@effect/sql-sqlite-bun";
import { expect, test } from "bun:test";
import { Effect, Fiber, Layer, Stream } from "effect";
import { RpcTest } from "effect/rpc";
import { mkdtempSync } from "node:fs";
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
const makeServices = (filename = ":memory:", home = mkdtempSync(join(tmpdir(), "clots-test-"))) => {
  const config = Layer.succeed(ClotsConfig, {
    home,
    port: 0,
    claudePath: "claude",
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

test("a linked server's bot reaches no bot of another project, and Personal reaches no project bot", async () => {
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
      projectId: site.id,
    });
    const from = (project: string | null) => ({
      id: scout.id,
      name: "Writer",
      server: "mbp",
      project,
    });

    // An accepted message would start a Claude session, so the test checks the refusals only.
    const fromOtherProject = yield* Effect.flip(
      rpc.DeliverBotMessage({ botId: scout.id, from: from("Blog"), text: "hi" }),
    );
    const fromPersonal = yield* Effect.flip(
      rpc.DeliverBotMessage({ botId: scout.id, from: from(null), text: "hi" }),
    );

    return [fromOtherProject._tag, fromPersonal._tag];
  });

  const refusals = await Effect.runPromise(
    program.pipe(
      Effect.scoped,
      Effect.provide(HandlersLayer.pipe(Layer.provideMerge(makeServices()))),
    ),
  );

  expect(refusals).toEqual(["BotNotFound", "BotNotFound"]);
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

test("a status line shows plain text, with a link shown by its text", () => {
  expect(plainStatusLine("## Done\n\nI **fixed** `it`.")).toBe("Done I fixed it.");
  expect(
    plainStatusLine(
      "[#12](https://github.com/a/b/pull/12) [#12 src/a.ts:3](https://github.com/a/b/pull/12/files#diff-x) why?",
    ),
  ).toBe("#12 #12 a.ts:3 why?");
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
