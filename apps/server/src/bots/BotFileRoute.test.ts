import { BOT_FILES_PATH } from "@clots/contracts";
import { BunHttpServer } from "@effect/platform-bun";
import { expect, test } from "bun:test";
import { Effect, Layer } from "effect";
import { HttpRouter, HttpServer } from "effect/http";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { BotFileRouteLayer } from "./BotFileRoute.ts";
import { BotRepository, type StoredBot } from "./BotRepository.ts";

/** Makes a bot with its own notes directory, which holds a screenshot and a browser profile with cookies. */
const makeBot = (home: string, id: string) => {
  const workingDirectory = join(home, "bots", id);
  mkdirSync(join(workingDirectory, ".browser-profile", "Default"), { recursive: true });
  writeFileSync(join(workingDirectory, "shot.png"), "png");
  writeFileSync(join(workingDirectory, ".browser-profile", "Default", "Cookies"), "secret");

  return { id, workingDirectory, projectDirectory: null } as unknown as StoredBot;
};

/** Runs the route for the given bots, and gives the status of a request for each path through the first bot. */
const statuses = (bots: ReadonlyArray<StoredBot>, paths: ReadonlyArray<string>) =>
  Effect.runPromise(
    Effect.gen(function* () {
      const address = yield* HttpServer.addressFormattedWith((each) => Effect.succeed(each));

      return yield* Effect.promise(() =>
        Promise.all(
          paths.map(async (path) => {
            const query = new URLSearchParams({ path });
            const response = await fetch(`${address}${BOT_FILES_PATH}/${bots[0]!.id}?${query}`);

            return response.status;
          }),
        ),
      );
    }).pipe(
      Effect.provide(
        HttpRouter.serve(BotFileRouteLayer, { disableLogger: true, disableListenLog: true }).pipe(
          Layer.provideMerge(BunHttpServer.layer({ hostname: "127.0.0.1", port: 0 })),
          Layer.provide(
            Layer.mock(BotRepository, {
              list: Effect.succeed(bots),
              find: (botId) => Effect.succeed(bots.find((bot) => bot.id === botId)),
            }),
          ),
        ),
      ),
      Effect.scoped,
    ),
  );

test("a bot shows its own files and the files in the notes directory of another bot", async () => {
  const home = mkdtempSync(join(tmpdir(), "clots-files-"));
  const scout = makeBot(home, "scout");
  const atlas = makeBot(home, "atlas");

  const result = await statuses(
    [scout, atlas],
    [join(scout.workingDirectory, "shot.png"), join(atlas.workingDirectory, "shot.png")],
  );

  expect(result).toEqual([200, 200]);
});

test("no file in a browser profile passes, of the bot itself or of another bot", async () => {
  const home = mkdtempSync(join(tmpdir(), "clots-files-"));
  const scout = makeBot(home, "scout");
  const atlas = makeBot(home, "atlas");

  const result = await statuses(
    [scout, atlas],
    [
      join(scout.workingDirectory, ".browser-profile", "Default", "Cookies"),
      join(atlas.workingDirectory, ".browser-profile", "Default", "Cookies"),
    ],
  );

  expect(result).toEqual([404, 404]);
});

test("a file outside the notes directories stays refused, also by a path with `..`", async () => {
  const home = mkdtempSync(join(tmpdir(), "clots-files-"));
  const scout = makeBot(home, "scout");
  writeFileSync(join(home, "outside.png"), "png");

  const result = await statuses(
    [scout],
    [join(home, "outside.png"), join(scout.workingDirectory, "..", "..", "outside.png")],
  );

  expect(result).toEqual([404, 404]);
});
