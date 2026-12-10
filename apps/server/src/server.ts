import { RPC_PATH, ClotsRpcs } from "@clots/contracts";
import { BunHttpServer } from "@effect/platform-bun";
import { SqliteClient } from "@effect/sql-sqlite-bun";
import { Duration, Effect, Layer } from "effect";
import { HttpMiddleware, HttpRouter, HttpStaticServer } from "effect/http";
import { RpcSerialization, RpcServer } from "effect/rpc";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

import { AttachmentRouteLayer } from "./bots/AttachmentRoute.ts";
import { BotFileRouteLayer } from "./bots/BotFileRoute.ts";
import { ServerRouteLayer } from "./bots/ServerRoute.ts";
import { BotRepository } from "./bots/BotRepository.ts";
import { BotSessions } from "./bots/BotSessions.ts";
import { Peers } from "./bots/Peers.ts";
import { ensureBrowser } from "./browser/BrowserEnvironment.ts";
import { BrowserProxyLayer } from "./browser/BrowserProxy.ts";
import { ClotsConfig } from "./config.ts";
import { MigrationsLayer } from "./persistence/Migrations.ts";
import { ProjectRepository } from "./projects/ProjectRepository.ts";
import { HandlersLayer } from "./rpc/Handlers.ts";
import { OriginCheckLayer } from "./rpc/OriginCheck.ts";
import { PushDevices } from "./push/PushDevices.ts";
import { ScheduleRepository } from "./schedules/ScheduleRepository.ts";
import { SchedulerLayer } from "./schedules/Scheduler.ts";
import { Sidecar } from "./sidecar/Sidecar.ts";

const SqlLayer = Layer.unwrap(
  Effect.gen(function* () {
    const config = yield* ClotsConfig;
    mkdirSync(config.home, { recursive: true });

    return MigrationsLayer.pipe(
      Layer.provideMerge(SqliteClient.layer({ filename: join(config.home, "clots.db") })),
    );
  }),
);

const ServicesLayer = Layer.mergeAll(SchedulerLayer, HandlersLayer).pipe(
  Layer.provideMerge(BotSessions.layer),
  Layer.provideMerge(Peers.layer),
  Layer.provideMerge(
    Layer.mergeAll(
      BotRepository.layer,
      ScheduleRepository.layer,
      ProjectRepository.layer,
      PushDevices.layer,
      Sidecar.layer,
    ),
  ),
  Layer.provide(SqlLayer),
);

const RpcLayer = RpcServer.layer(ClotsRpcs).pipe(
  Layer.provide(RpcServer.layerProtocolWebsocket({ path: RPC_PATH })),
  Layer.provide(RpcSerialization.layerJson),
);

/** Cache lifetime for Vite's content-hashed files under `/assets/`. */
const IMMUTABLE_CACHE_CONTROL = "public, max-age=31536000, immutable";

/**
 * Compresses eligible HTTP responses using the client's `Accept-Encoding` preference.
 * Prefers `zstd` and `br` over `gzip` and `deflate`, adds `Vary: Accept-Encoding`, and skips
 * WebSocket upgrades, `206` ranges, `304` responses, and already-compressed media.
 */
export const CompressionLayer = HttpRouter.middleware(
  HttpMiddleware.compression({ algorithms: ["zstd", "br", "gzip", "deflate"] }),
  { global: true },
);

/**
 * Serves the built web client from `webRoot`.
 * Vite content-hashes files under `/assets/`, so browsers can keep them without revalidating.
 * Everything else (`index.html`, SPA fallback, `icon.svg`, `manifest.webmanifest`) stays
 * `no-cache` so clients pick up a new build right away instead of running an old one.
 */
export const makeWebLayer = (webRoot: string) =>
  Layer.mergeAll(
    HttpStaticServer.layer({
      root: join(webRoot, "assets"),
      prefix: "/assets",
      index: undefined,
      cacheControl: IMMUTABLE_CACHE_CONTROL,
    }),
    HttpStaticServer.layer({
      root: webRoot,
      spa: true,
      cacheControl: "no-cache",
    }),
  );

/** Serves the built web client. The server also runs without a build, for example behind `vite dev`. */
const WebLayer = Layer.unwrap(
  Effect.gen(function* () {
    const { webRoot } = yield* ClotsConfig;
    if (webRoot === undefined) {
      return Layer.empty;
    }

    return makeWebLayer(webRoot);
  }),
);

/**
 * WebSocket compression settings for the server. RPC streams resend JSON snapshots whose fields
 * repeat across updates, so a small per-socket deflate window compresses them tightly while keeping
 * memory bounded.
 */
export const SERVER_WEBSOCKET_OPTIONS = {
  perMessageDeflate: { compress: "64KB", decompress: "shared" },
  compressionThreshold: 256,
} as const;

/** The whole clots server. The sidecar is the only way in from another machine, so it binds to loopback. */
export const ServerLayer = Layer.unwrap(
  Effect.gen(function* () {
    const config = yield* ClotsConfig;

    // The download runs in the background, so the server answers at once.
    yield* Effect.forkDetach(ensureBrowser);

    return HttpRouter.serve(
      Layer.mergeAll(
        RpcLayer,
        BrowserProxyLayer,
        AttachmentRouteLayer,
        BotFileRouteLayer,
        ServerRouteLayer,
        WebLayer,
        CompressionLayer,
        OriginCheckLayer,
      ),
      { disableLogger: true },
    ).pipe(
      Layer.provide(ServicesLayer),
      Layer.provide(
        BunHttpServer.layer({
          hostname: "127.0.0.1",
          port: config.port,
          // An open client connection would keep the server up and answering for the default 20 seconds after a stop, such as when the app quits.
          gracefulShutdownTimeout: Duration.seconds(1),
          websocket: SERVER_WEBSOCKET_OPTIONS,
        }),
      ),
    );
  }),
).pipe(Layer.provide(ClotsConfig.layer));
