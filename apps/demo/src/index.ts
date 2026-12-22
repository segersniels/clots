import {
  ATTACHMENTS_PATH,
  BROWSER_STREAM_PATH,
  ClotsRpcs,
  RPC_PATH,
  SERVER_PATH,
  type ServerDescriptor,
} from "@clots/contracts";
import { Context, Effect, Layer } from "effect";
import { NetAddress } from "effect/net";
import { RpcSerialization, RpcServer } from "effect/rpc";
import { Socket, SocketServer } from "effect/socket";

import { makeDemo } from "./demo.ts";
import { makeSeed, type DemoState } from "./seed.ts";

/** How long the demo keeps what a visitor changed after they leave. */
const KEEP_MS = 30 * 60_000;

/** How long the object waits after a change before it stores the state, so that a busy turn stores it once. */
const SAVE_DELAY_MS = 1000;

/** The largest state that the object stores. Cloudflare takes at most 2 MB for one value. */
const MAX_STATE_BYTES = 1_500_000;

const STATE_KEY = "state";

/** The parts of the Cloudflare runtime that the demo uses. */
interface DurableObjectState {
  readonly storage: {
    get(key: string): Promise<string | undefined>;
    put(key: string, value: string): Promise<void>;
    deleteAll(): Promise<void>;
    setAlarm(time: number): Promise<void>;
  };
}

interface Env {
  readonly VISITOR: {
    idFromName(name: string): unknown;
    get(id: unknown): { fetch(request: Request): Promise<Response> };
  };
  readonly VISITOR_LIMIT: { limit(options: { key: string }): Promise<{ success: boolean }> };
}

declare const WebSocketPair: new () => {
  readonly 0: WebSocket;
  readonly 1: WebSocket & { accept(): void };
};

/** Serves one socket of a client until it closes. */
type ServeSocket = (socket: Socket.Socket) => Effect.Effect<unknown, unknown>;

/** The running demo of a visitor. */
interface Visit {
  readonly demo: Effect.Success<ReturnType<typeof makeDemo>>;
  readonly serveSocket: ServeSocket;
}

/** Starts the RPC server without a port. The object accepts each socket and gives it to the result. */
const startRpcServer = (handlers: Visit["demo"]["handlers"]) =>
  new Promise<ServeSocket>((resolve) => {
    const sockets = Layer.succeed(SocketServer.SocketServer, {
      address: NetAddress.unixPathAddress("visitor"),
      run: (handler) =>
        Effect.contextWith((context: Context.Context<never>) => {
          resolve((socket) =>
            Effect.provideContext(handler(socket) as Effect.Effect<unknown, unknown>, context),
          );

          return Effect.never;
        }),
    });

    // Without `disableFatalDefects`, one failed call makes each client start all its streams again.
    RpcServer.layer(ClotsRpcs, { disableFatalDefects: true }).pipe(
      Layer.provide(ClotsRpcs.toLayer(handlers)),
      Layer.provide(RpcServer.layerProtocolSocketServer),
      Layer.provide(sockets),
      Layer.provide(RpcSerialization.layerJson),
      Layer.launch,
      Effect.runFork,
    );
  });

/** The demo of one visitor: a Durable Object that Cloudflare starts for their address. */
export class Visitor {
  private visit: Promise<Visit> | undefined;
  private saveTimer: ReturnType<typeof setTimeout> | undefined;
  private openSockets = 0;

  constructor(private readonly context: DurableObjectState) {}

  private async start(timeZone: string): Promise<Visit> {
    const { storage } = this.context;
    const stored = await storage.get(STATE_KEY);
    const state: DemoState =
      stored === undefined ? makeSeed(Date.now(), timeZone) : JSON.parse(stored);

    const onChange = () => {
      this.saveTimer ??= setTimeout(() => {
        this.saveTimer = undefined;
        void this.save(state);
      }, SAVE_DELAY_MS);
    };
    const demo = Effect.runSync(makeDemo({ state, timeZone, onChange }));

    return { demo, serveSocket: await startRpcServer(demo.handlers) };
  }

  private async save(state: DemoState) {
    const text = JSON.stringify(state);
    if (new TextEncoder().encode(text).length > MAX_STATE_BYTES) {
      return;
    }

    await this.context.storage.put(STATE_KEY, text);
    await this.context.storage.setAlarm(Date.now() + KEEP_MS);
  }

  /** Forgets the visitor some time after their last change, unless the app is still open. */
  async alarm() {
    if (this.openSockets > 0) {
      await this.context.storage.setAlarm(Date.now() + KEEP_MS);

      return;
    }

    this.visit = undefined;
    await this.context.storage.deleteAll();
  }

  async fetch(request: Request): Promise<Response> {
    const { cf } = request as Request & { readonly cf?: { readonly timezone?: string } };
    this.visit ??= this.start(cf?.timezone ?? "UTC");
    const { demo, serveSocket } = await this.visit;
    const { pathname } = new URL(request.url);

    if (pathname.startsWith(`${ATTACHMENTS_PATH}/`)) {
      const file = demo.findFile(pathname.split("/").at(-1) ?? "");

      return file === undefined
        ? new Response(null, { status: 404 })
        : new Response(file.bytes, {
            headers: {
              "content-type": file.mediaType,
              // A visitor can send any file, so no script in it runs on this address.
              "content-security-policy": "sandbox",
              "x-content-type-options": "nosniff",
            },
          });
    }

    const { 0: client, 1: server } = new WebSocketPair();
    server.accept();

    // The bots have no browser. A stream that stays open and silent keeps the app from trying again and again.
    if (pathname === RPC_PATH) {
      this.openSockets += 1;
      const routines = demo.runDueRoutines.pipe(
        Effect.andThen(Effect.sleep("15 seconds")),
        Effect.forever,
      );

      Effect.gen(function* () {
        yield* Effect.forkScoped(routines);
        const socket = yield* Socket.fromWebSocket(Effect.succeed(server), {
          disableReconnects: true,
        });
        yield* serveSocket(socket);
      }).pipe(
        Effect.scoped,
        Effect.ignore,
        Effect.ensuring(
          Effect.sync(() => {
            this.openSockets -= 1;
          }),
        ),
        Effect.runFork,
      );
    }

    return new Response(null, { status: 101, webSocket: client } as ResponseInit);
  }
}

/** Names the visitor by their address. A phone changes the second half of its IPv6 address, but keeps the first. */
export const visitorOf = (address: string) =>
  address.includes(":") ? address.split(":").slice(0, 4).join(":") : address;

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname === SERVER_PATH) {
      return Response.json({ name: "demo" } satisfies ServerDescriptor);
    }

    const opensSocket =
      request.headers.get("upgrade") === "websocket" &&
      (pathname === RPC_PATH || pathname.startsWith(`${BROWSER_STREAM_PATH}/`));
    const readsFile = request.method === "GET" && pathname.startsWith(`${ATTACHMENTS_PATH}/`);

    if (!opensSocket && !readsFile) {
      return new Response("Not found", { status: 404 });
    }

    // Each visitor gets a demo of their own, so nobody reads what another visitor typed.
    const visitor = visitorOf(request.headers.get("cf-connecting-ip") ?? "local");
    const { success } = await env.VISITOR_LIMIT.limit({ key: visitor });
    if (!success) {
      return new Response("Too many requests", { status: 429 });
    }

    return env.VISITOR.get(env.VISITOR.idFromName(visitor)).fetch(request);
  },
};
