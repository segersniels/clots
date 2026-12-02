import { ClotsRpcs, RPC_PATH, normalizeServerUrl } from "@clots/contracts";
import { BunHttpServer } from "@effect/platform-bun";
import { SqliteClient } from "@effect/sql-sqlite-bun";
import { expect, test } from "bun:test";
import { Effect, Layer, Stream } from "effect";
import { HttpRouter, HttpServer } from "effect/http";
import { RpcSerialization, RpcServer } from "effect/rpc";

import { MigrationsLayer } from "../persistence/Migrations.ts";
import { Sidecar } from "../sidecar/Sidecar.ts";
import { Peers, serverName } from "./Peers.ts";

/** The address of this server on the tailnet in the tests. Nothing listens there. */
const OWN_URL = "https://clots-titus.tail1234.ts.net";

/** Runs another server that answers the link calls only, and records them. */
const otherServer = (calls: Array<string>) =>
  HttpRouter.serve(
    RpcServer.layer(ClotsRpcs).pipe(
      Layer.provide(RpcServer.layerProtocolWebsocket({ path: RPC_PATH })),
      Layer.provide(RpcSerialization.layerJson),
      // The streams that a linked server follows stay silent: these tests check the link calls only.
      Layer.provide(
        ClotsRpcs.toLayer({
          WatchServer: () => Stream.never,
          WatchBots: () => Stream.never,
          WatchProjects: () => Stream.never,
          LinkServer: ({ url }: { url: string }) =>
            Effect.sync(() => {
              calls.push(`link ${url}`);
            }),
          UnlinkServer: ({ url }: { url: string }) =>
            Effect.sync(() => {
              calls.push(`unlink ${url}`);

              return { bothSides: true };
            }),
        } as never),
      ),
    ),
    { disableLogger: true, disableListenLog: true },
  ).pipe(Layer.provideMerge(BunHttpServer.layer({ hostname: "127.0.0.1", port: 0 })));

/** Gives the address of the other server. */
const otherAddress = HttpServer.addressFormattedWith((address) => Effect.succeed(address));

/** Builds this server's links, with remote access at `ownUrl`, or off without it. */
const peersLayer = (ownUrl: string | undefined) =>
  Peers.layer.pipe(
    Layer.provide(
      Layer.mock(Sidecar, {
        status: Effect.succeed(
          ownUrl === undefined
            ? { state: "off" as const }
            : { state: "ready" as const, url: ownUrl },
        ),
      }),
    ),
    Layer.provide(MigrationsLayer),
    Layer.provide(SqliteClient.layer({ filename: ":memory:" })),
  );

test("a server's name is its host name without the domain, cut to fit", () => {
  expect(serverName("titus")).toBe("titus");
  expect(serverName("Nielss-MacBook-Pro.local")).toBe("Nielss-MacBook-Pro");
  expect(serverName("a-very-long-machine-name-here.lan")).toBe("a-very-long-machine…");
});

test("two spellings of one server address give the same address", () => {
  expect(normalizeServerUrl("https://Clots-Titus.tail1234.ts.net/")).toBe(
    "https://clots-titus.tail1234.ts.net",
  );
  expect(normalizeServerUrl(" clots-titus.tail1234.ts.net ")).toBe(
    "https://clots-titus.tail1234.ts.net",
  );
  expect(normalizeServerUrl("http://127.0.0.1:4587/path")).toBe("http://127.0.0.1:4587");
});

test("a link asks the other server to link back first, and an unlink asks it to unlink", async () => {
  const calls: Array<string> = [];
  const program = Effect.gen(function* () {
    const other = yield* otherAddress;
    const peers = yield* Peers;

    yield* peers.link(other, true);
    const linked = peers.links().map((link) => link.url);
    const unlinked = yield* peers.unlink(other, true);

    return { other, linked, unlinked, after: peers.links() };
  });

  const result = await Effect.runPromise(
    program.pipe(
      Effect.provide(Layer.merge(peersLayer(OWN_URL), otherServer(calls))),
      Effect.scoped,
    ),
  );

  expect(calls).toEqual([`link ${OWN_URL}`, `unlink ${OWN_URL}`]);
  expect(result.linked).toEqual([normalizeServerUrl(result.other)]);
  expect(result.unlinked).toEqual({ bothSides: true });
  expect(result.after).toEqual([]);
});

test("a server without remote access links nothing, because the other server cannot reach it", async () => {
  const calls: Array<string> = [];
  const program = Effect.gen(function* () {
    const other = yield* otherAddress;
    const peers = yield* Peers;
    const failure = yield* Effect.flip(peers.link(other, true));

    return { reason: failure.reason, links: peers.links() };
  });

  const result = await Effect.runPromise(
    program.pipe(
      Effect.provide(Layer.merge(peersLayer(undefined), otherServer(calls))),
      Effect.scoped,
    ),
  );

  expect(result).toEqual({ reason: "not_exposed", links: [] });
  expect(calls).toEqual([]);
});

test("a server that does not answer is not linked", async () => {
  const program = Effect.gen(function* () {
    const peers = yield* Peers;
    const failure = yield* Effect.flip(peers.link("http://127.0.0.1:9", true));

    return { reason: failure.reason, links: peers.links() };
  });

  const result = await Effect.runPromise(
    program.pipe(Effect.provide(peersLayer(OWN_URL)), Effect.scoped),
  );

  expect(result).toEqual({ reason: "unreachable", links: [] });
}, 40_000);

test("an unlink while the other server is offline removes this side and says so", async () => {
  const program = Effect.gen(function* () {
    const peers = yield* Peers;

    // The other side asked to link, so this side keeps the link without a call.
    yield* peers.link("http://127.0.0.1:9", false);
    const unlinked = yield* peers.unlink("http://127.0.0.1:9", true);

    return { unlinked, links: peers.links() };
  });

  const result = await Effect.runPromise(
    program.pipe(Effect.provide(peersLayer(OWN_URL)), Effect.scoped),
  );

  expect(result).toEqual({ unlinked: { bothSides: false }, links: [] });
}, 10_000);
