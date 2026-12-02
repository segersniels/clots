import {
  ClotsRpcs,
  LinkFailed,
  RPC_PATH,
  SERVER_PATH,
  ServerDescriptor,
  OFFLINE_AFTER_MS,
  normalizeServerUrl,
  type BotId,
  type BotStatus,
  type Message,
  type ServerLink,
} from "@clots/contracts";
import {
  Cause,
  Context,
  Duration,
  Effect,
  Fiber,
  Layer,
  ManagedRuntime,
  Schedule,
  Schema,
  Stream,
} from "effect";
import { RpcClient, RpcClientError, RpcSerialization } from "effect/rpc";
import { Socket } from "effect/socket";
import { SqlClient } from "effect/sql";
import { hostname } from "node:os";

import { Sidecar } from "../sidecar/Sidecar.ts";

/** How long a call to a linked server may take before the bot hears that the server did not answer. */
const CALL_TIMEOUT = Duration.seconds(5);

/** Gives how long a link waits for the other server. A tailnet route to a machine that wakes up takes longer than loopback. */
const probeTimeout = (url: string) =>
  /^https?:\/\/(127\.0\.0\.1|localhost)(:|$)/.test(url)
    ? Duration.seconds(3)
    : Duration.seconds(10);

/** The longest server name. The sidebar and the hover cards have little room. */
const MAX_SERVER_NAME_LENGTH = 20;

/** Builds the name of a server from its host name: without the domain, and cut to fit. */
export const serverName = (host: string) => {
  const [name = host] = host.split(".");

  return name.length > MAX_SERVER_NAME_LENGTH
    ? `${name.slice(0, MAX_SERVER_NAME_LENGTH - 1)}…`
    : name;
};

/** A bot on a linked server, as the clots tools of this server see it. */
export interface RemoteBot {
  readonly id: BotId;
  readonly name: string;
  /** The id on the linked server. The bot is reached by `projectName`, because ids differ between servers. */
  readonly projectId: string | null;
  readonly projectName: string | null;
  readonly status: BotStatus;
  /** The linked server's address, which routes calls. */
  readonly serverUrl: string;
  /** The linked server's name, which the bot reads. */
  readonly server: string;
  /** The server answers now. An offline server keeps the bots that it had last. */
  readonly online: boolean;
}

class PeerRpc extends Context.Service<
  PeerRpc,
  RpcClient.FromGroup<typeof ClotsRpcs, RpcClientError.RpcClientError>
>()("clots/bots/PeerRpc") {}

/** One linked server: its RPC connection, and what its streams sent last. */
interface Peer {
  readonly url: string;
  readonly rpc: ManagedRuntime.ManagedRuntime<PeerRpc, never>;
  readonly state: {
    online: boolean;
    /** When the connection was lost or the first attempt failed, or `null` while nothing failed. */
    lostAt: number | null;
    name: string | null;
    bots: ReadonlyArray<Omit<RemoteBot, "serverUrl" | "server" | "online" | "projectName">>;
    projectNames: ReadonlyMap<string, string>;
  };
  readonly followers: Array<Fiber.Fiber<unknown, unknown>>;
}

/** Opens an RPC connection to a server. The protocol opens the socket again after a failure, as a client's does. */
const connect = (url: string): Peer => {
  const state: Peer["state"] = {
    online: false,
    lostAt: null,
    name: null,
    bots: [],
    projectNames: new Map(),
  };
  const hooks = Layer.succeed(RpcClient.ConnectionHooks, {
    onConnect: Effect.sync(() => {
      state.online = true;
      state.lostAt = null;
    }),

    // The hook also runs after each failed attempt, so a server that never answered counts as lost too.
    onDisconnect: Effect.sync(() => {
      state.online = false;
      state.lostAt ??= Date.now();
    }),
  });
  const protocol = RpcClient.layerProtocolSocket({ retryTransientErrors: true }).pipe(
    Layer.provide([
      Socket.layerWebSocket(url.replace(/^http/, "ws") + RPC_PATH).pipe(
        Layer.provide(Socket.layerWebSocketConstructorGlobal),
      ),
      RpcSerialization.layerJson,
      hooks,
    ]),
  );

  return {
    url,
    rpc: ManagedRuntime.make(
      Layer.effect(PeerRpc, RpcClient.make(ClotsRpcs)).pipe(Layer.provide(protocol)),
    ),
    state,
    followers: [],
  };
};

/** Runs a call on a server's connection, and fails when it does not answer in time. */
const callPeer = <A>(
  peer: Peer,
  use: (rpc: PeerRpc["Service"]) => Effect.Effect<A, unknown>,
  timeout = CALL_TIMEOUT,
) =>
  Effect.tryPromise({
    try: () =>
      peer.rpc.runPromise(
        Effect.service(PeerRpc).pipe(
          Effect.flatMap(use),
          Effect.timeoutOrElse({ duration: timeout, orElse: () => Effect.fail("timeout") }),
        ),
      ),
    catch: (error) => error,
  });

/**
 * Asks the server at `url` to describe itself over plain HTTP, and checks that it is the server at that
 * address. One retry lets a short network drop pass; the timeout bounds both tries.
 */
const probe = (url: string) => {
  const timeout = probeTimeout(url);

  return Effect.tryPromise((signal) =>
    fetch(url + SERVER_PATH, { signal }).then((response) =>
      response.ok ? response.json() : Promise.reject(new Error(`status ${response.status}`)),
    ),
  ).pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(ServerDescriptor)),
    Effect.retry({ times: 1, schedule: Schedule.spaced("1 second") }),
    Effect.timeout(timeout),
    Effect.mapError((error) =>
      Cause.isTimeoutError(error)
        ? new LinkFailed({ reason: "no_answer", seconds: Duration.toSeconds(timeout) })
        : new LinkFailed({ reason: "unreachable" }),
    ),
    Effect.flatMap((descriptor) =>
      descriptor.url === undefined || normalizeServerUrl(descriptor.url) === url
        ? Effect.succeed(timeout)
        : Effect.fail(new LinkFailed({ reason: "other_server", answeredAs: descriptor.name })),
    ),
  );
};

/** Keeps a server's name, bots and project names current. A dropped stream starts again. */
const follow = (peer: Peer) => {
  const watch = <A>(
    open: (rpc: PeerRpc["Service"]) => Stream.Stream<A, unknown>,
    keep: (value: A) => void,
  ) =>
    Effect.service(PeerRpc).pipe(
      Effect.flatMap((rpc) =>
        open(rpc).pipe(Stream.runForEach((value) => Effect.sync(() => keep(value)))),
      ),
      Effect.ignore,
      Effect.repeat(Schedule.spaced("2 seconds")),
    );

  peer.followers.push(
    peer.rpc.runFork(
      watch(
        (rpc) => rpc.WatchServer(),
        (info) => {
          peer.state.name = info.name;
        },
      ),
    ),
    peer.rpc.runFork(
      watch(
        (rpc) => rpc.WatchBots(),
        (bots) => {
          peer.state.bots = bots;
        },
      ),
    ),
    peer.rpc.runFork(
      watch(
        (rpc) => rpc.WatchProjects(),
        (list) => {
          peer.state.projectNames = new Map(
            list.projects.map((project) => [project.id, project.name]),
          );
        },
      ),
    ),
  );
};

/** Closes a server's connection and stops following it. */
const disconnect = (peer: Peer) =>
  Effect.promise(async () => {
    await Promise.all(peer.followers.map((fiber) => Effect.runPromise(Fiber.interrupt(fiber))));
    await peer.rpc.dispose();
  });

/** The other clots servers of the operator that this server is linked with, and the bots on them that this server's bots reach. */
export class Peers extends Context.Service<
  Peers,
  {
    /** This server's name, which its bots sign their messages to linked servers with. */
    readonly ownName: string;
    /** Lists the bots of all linked servers, with the last known list of an offline server. */
    readonly bots: () => ReadonlyArray<RemoteBot>;
    readonly links: () => ReadonlyArray<ServerLink>;
    /** Links this server with another. With `linkBack`, the other server must link back first, or nothing is linked. */
    readonly link: (url: string, linkBack: boolean) => Effect.Effect<void, LinkFailed>;
    /** Unlinks this server from another. Tells whether the other server unlinked too. */
    readonly unlink: (url: string, unlinkBack: boolean) => Effect.Effect<{ bothSides: boolean }>;
    /** Gives a remote bot a message from a bot of this server. Fails with a reason for the bot when the server does not answer. */
    readonly deliver: (
      bot: RemoteBot,
      from: { readonly id: BotId; readonly name: string; readonly projectName: string | null },
      text: string,
    ) => Effect.Effect<void, string>;
    /** Reads the last messages of a remote bot. */
    readonly messages: (
      bot: RemoteBot,
      count: number,
    ) => Effect.Effect<ReadonlyArray<Message>, string>;
  }
>()("clots/bots/Peers") {
  static readonly layer = Layer.effect(
    Peers,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const sidecar = yield* Sidecar;
      const ownName = serverName(hostname());
      const peers = new Map<string, Peer>();

      /** Starts following a linked server. */
      const add = (peer: Peer) => {
        peers.set(peer.url, peer);
        follow(peer);
      };

      const stored = yield* sql<{ url: string }>`SELECT url FROM peers`.pipe(Effect.orDie);
      for (const { url } of stored) {
        add(connect(url));
      }

      yield* Effect.addFinalizer(() =>
        Effect.forEach([...peers.values()], disconnect, { discard: true }),
      );

      /** Gives the reason that a bot reads when a call to a linked server fails. It must not retry on its own: a retry loop can run for hours. */
      const failureFor = (bot: RemoteBot, peer: Peer | undefined) =>
        peer?.state.online === true
          ? `${bot.server} did not answer. Tell the operator, and do not try again on your own.`
          : `${bot.server} is offline. Tell the operator, and do not try again on your own.`;

      /** Runs a call on the bot's server, and turns a failure into a reason for the bot. */
      const callFor = <A>(
        bot: RemoteBot,
        use: (rpc: PeerRpc["Service"]) => Effect.Effect<A, unknown>,
      ) => {
        const peer = peers.get(bot.serverUrl);
        if (peer === undefined || !peer.state.online) {
          return Effect.fail(failureFor(bot, peer));
        }

        return callPeer(peer, use).pipe(Effect.mapError(() => failureFor(bot, peer)));
      };

      /** Asks a server to link back to this one, before this server keeps the link. */
      const linkOtherSide = (url: string) =>
        Effect.gen(function* () {
          // The other server reaches this one only on the tailnet, so a server without remote access cannot link.
          const own = yield* sidecar.status;
          if (own.url === undefined) {
            return yield* new LinkFailed({ reason: "not_exposed" });
          }

          // The probe decides whether the other server is there. The call after it gets the same time for its new connection.
          const timeout = yield* probe(url);
          const peer = connect(url);
          const ownUrl = normalizeServerUrl(own.url);
          yield* callPeer(
            peer,
            (rpc) => rpc.LinkServer({ url: ownUrl, linkBack: false }),
            timeout,
          ).pipe(
            Effect.mapError(() => new LinkFailed({ reason: "unreachable" })),
            Effect.tapError(() => Effect.promise(() => peer.rpc.dispose())),
          );

          return peer;
        });

      /** Asks a linked server to unlink this server too. Tells whether it did. */
      const unlinkOtherSide = (peer: Peer) =>
        Effect.gen(function* () {
          // The other server knows this server by its tailnet address only.
          const own = yield* sidecar.status;
          if (own.url === undefined) {
            return false;
          }

          const ownUrl = normalizeServerUrl(own.url);
          const unlinked = yield* callPeer(peer, (rpc) =>
            rpc.UnlinkServer({ url: ownUrl, unlinkBack: false }),
          ).pipe(Effect.result);

          return unlinked._tag === "Success";
        });

      return Peers.of({
        ownName,

        bots: () =>
          [...peers.values()].flatMap((peer) =>
            peer.state.bots.flatMap((bot) => {
              const projectName =
                bot.projectId === null ? null : peer.state.projectNames.get(bot.projectId);

              // A project bot whose project name has not come yet would count as Personal, so it waits.
              if (projectName === undefined) {
                return [];
              }

              return [
                {
                  id: bot.id,
                  name: bot.name,
                  projectId: bot.projectId,
                  projectName,
                  status: bot.status,
                  serverUrl: peer.url,
                  server: peer.state.name ?? new URL(peer.url).hostname,
                  online: peer.state.online,
                },
              ];
            }),
          ),

        links: () =>
          [...peers.values()].map((peer) => ({
            url: peer.url,
            name: peer.state.name,
            // A new link, or one that dropped a moment ago, does not show as offline yet.
            online:
              peer.state.online ||
              peer.state.lostAt === null ||
              Date.now() - peer.state.lostAt < OFFLINE_AFTER_MS,
          })),

        link: (address, linkBack) =>
          Effect.gen(function* () {
            const url = normalizeServerUrl(address);
            if (peers.has(url)) {
              return;
            }

            // A link with its own address would list each bot of this server twice, as its own and as a remote bot.
            const own = yield* sidecar.status;
            if (own.url !== undefined && normalizeServerUrl(own.url) === url) {
              return yield* new LinkFailed({ reason: "same_server" });
            }

            const peer = linkBack ? yield* linkOtherSide(url) : connect(url);

            // Two link calls for one address can both get here. The first connection stays.
            if (peers.has(url)) {
              return yield* disconnect(peer);
            }

            yield* sql`INSERT OR IGNORE INTO peers (url, created_at) VALUES (${url}, ${Date.now()})`.pipe(
              Effect.orDie,
            );
            add(peer);
          }),

        unlink: (address, unlinkBack) =>
          Effect.gen(function* () {
            const url = normalizeServerUrl(address);
            const peer = peers.get(url);
            yield* sql`DELETE FROM peers WHERE url = ${url}`.pipe(Effect.orDie);
            if (peer === undefined) {
              return { bothSides: true };
            }

            peers.delete(url);
            const bothSides = unlinkBack ? yield* unlinkOtherSide(peer) : true;
            yield* disconnect(peer);

            return { bothSides };
          }),

        deliver: (bot, from, text) =>
          callFor(bot, (rpc) =>
            rpc.DeliverBotMessage({
              botId: bot.id,
              from: { id: from.id, name: from.name, server: ownName, project: from.projectName },
              text,
            }),
          ),

        messages: (bot, count) =>
          callFor(bot, (rpc) =>
            // The newest page: every sequence is below the largest number.
            rpc.GetMessages({
              botId: bot.id,
              beforeSequence: Number.MAX_SAFE_INTEGER,
              limit: count,
            }),
          ),
      });
    }),
  );
}
