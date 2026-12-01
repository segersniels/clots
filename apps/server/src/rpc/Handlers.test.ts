import { ClotsRpcs } from "@clots/contracts";
import { SqliteClient } from "@effect/sql-sqlite-bun";
import { expect, test } from "bun:test";
import { Effect, Layer } from "effect";
import { RpcTest } from "effect/rpc";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { BotRepository } from "../bots/BotRepository.ts";
import { BotSessions } from "../bots/BotSessions.ts";
import { ClotsConfig } from "../config.ts";
import { MigrationsLayer } from "../persistence/Migrations.ts";
import { ProjectRepository } from "../projects/ProjectRepository.ts";
import { PushDevices } from "../push/PushDevices.ts";
import { ScheduleRepository } from "../schedules/ScheduleRepository.ts";
import { Sidecar } from "../sidecar/Sidecar.ts";
import { HandlersLayer } from "./Handlers.ts";

test("a clone does not move on its own, and the move of its bot takes it along", async () => {
  const config = Layer.succeed(ClotsConfig, {
    home: mkdtempSync(join(tmpdir(), "clots-test-")),
    port: 0,
    claudePath: "claude",
    webRoot: undefined,
    webDevPort: undefined,
    tailnet: false,
  });
  const services = BotSessions.layer.pipe(
    Layer.provideMerge(
      Layer.mergeAll(
        BotRepository.layer,
        ProjectRepository.layer,
        ScheduleRepository.layer,
        PushDevices.layer,
        Layer.mock(Sidecar, {}),
      ),
    ),
    Layer.provide(MigrationsLayer),
    Layer.provide(SqliteClient.layer({ filename: ":memory:" })),
    Layer.provideMerge(config),
  );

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
    program.pipe(Effect.scoped, Effect.provide(HandlersLayer.pipe(Layer.provideMerge(services)))),
  );

  expect(refusal._tag).toBe("CloneIsReadOnly");
  expect(afterRefusal).toEqual([null, null]);
  expect(afterMove).toEqual([siteId, siteId]);
});
