import {
  ATTACHMENTS_PATH,
  ClotsRpcs,
  RPC_PATH,
  type ApprovalDecision,
  type Attachment,
  type Bot,
  type BotId,
  type BotModel,
  type BotSummary,
  type BrowserAction,
  type CredentialField,
  type LoginDecision,
  type LoginSource,
  type Message,
  type Project,
  type ProjectList,
  type Upload,
  type RoutinePlace,
  type Schedule,
  type Skill,
  type GitHubPerson,
  type PullRequest,
  type PullRequestRef,
  type PullRequestReviewComment,
  type PullRequestSummary,
  type UpdateInfo,
  type Account,
  type MessageHit,
  type BotSkill,
  type RemoteAccess,
  type ServerInfo,
  type ClientDiagnostics,
} from "@clots/contracts";
import {
  Cause,
  Context,
  Duration,
  Effect,
  Fiber,
  Layer,
  ManagedRuntime,
  Redacted,
  Schedule as RetrySchedule,
  Semaphore,
  Stream,
} from "effect";
import { RpcClient, RpcClientError, RpcSerialization } from "effect/rpc";
import { Socket } from "effect/socket";

import { summarizePullRequest, withUnknownRpcFallback } from "./pull-requests.ts";
import { makeStore, type Store } from "./store.ts";
import { applyThreadEvent, emptyThread, seedThreadState, type ThreadState } from "./thread.ts";
import { RESUBSCRIBE_AFTER_HIDDEN_MS } from "./visibility.ts";

/** How many messages one page back through a thread holds, as many as the server sends when a thread opens. */
const OLDER_PAGE_SIZE = 50;

/**
 * How often the RPC socket pings an idle server. Raising this above Effect's 5-second default
 * cuts idle WebSocket chatter while staying well under proxy idle timeouts.
 */
const PING_INTERVAL: Duration.Input = "20 seconds";

/**
 * Checks whether a call failed because the connection was lost. The server can have run such a call,
 * because only the answer may be missing.
 */
const lostConnection = (error: unknown) =>
  error instanceof RpcClientError.RpcClientError && error.reason._tag.startsWith("Socket");

/** A file ready to send as raw binary bytes, or to base64-encode when an older server requires it. */
export interface BinaryUpload {
  readonly name: string;
  readonly mediaType: string;
  readonly bytes: Uint8Array;
}

/** Encodes raw bytes as base64 in chunks so large files do not exceed the JS engine's argument limit. */
export const encodeBase64 = (bytes: Uint8Array) => {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }

  return btoa(binary);
};

/** Converts binary upload data to an `ArrayBuffer` or `Blob` accepted by both browsers and React Native `fetch`. */
const toRequestBody = (body: Uint8Array | Blob): ArrayBuffer | Blob => {
  if (body instanceof Blob) {
    return body;
  }

  if (
    body.buffer instanceof ArrayBuffer &&
    body.byteOffset === 0 &&
    body.byteLength === body.buffer.byteLength
  ) {
    return body.buffer;
  }

  return body.slice().buffer;
};

export type ConnectionState = "connecting" | "connected" | "disconnected";

export interface ClotsClient {
  readonly connection: Store<ConnectionState>;
  readonly bots: Store<ReadonlyArray<BotSummary>>;
  readonly projects: Store<ReadonlyArray<Project>>;
  /** Holds the number of projects above Personal in the sidebar. */
  readonly personalIndex: Store<number>;
  thread(botId: BotId): Store<ThreadState>;
  /**
   * Seeds an unsynced, unsubscribed thread store with cached messages so its first `SubscribeThread`
   * resumes from `lastSequence` instead of re-downloading the latest page. `cachedAt` is the time at
   * which the cache was current with the server. A cache older than `SEED_MAX_AGE_MS` is not applied,
   * because the server sends each message after the resume point without a limit. Returns `true` when applied.
   */
  seedThread(botId: BotId, cached: ReadonlyArray<Message>, cachedAt: number): boolean;
  /** Loads the page of messages before the oldest one that the thread holds. It resolves when the thread has them. */
  loadOlderMessages(botId: BotId): Promise<void>;
  /**
   * Reads up to `limit` messages right before `beforeSequence` or right after `afterSequence`, oldest
   * first, without adding them to the thread. A thread opens around an old search result with them.
   */
  readMessages(
    botId: BotId,
    place: { beforeSequence: number } | { afterSequence: number },
    limit: number,
  ): Promise<ReadonlyArray<Message>>;
  /**
   * Counts the operator as a viewer of the bot's conversation until the returned function runs. A
   * viewed bot does not turn unread. While `focused` holds, the phones stay quiet about the bot.
   */
  viewBot(botId: BotId, focused: Store<boolean>): () => void;
  /** Follows the routines of a bot. It holds `null` until the first list arrives. */
  schedules(botId: BotId): Store<ReadonlyArray<Schedule> | null>;
  skills(botId: BotId): Store<ReadonlyArray<Skill>>;
  /** Follows the skills that only this bot has, from its files. It holds `null` until the first list arrives. */
  botSkills(botId: BotId): Store<ReadonlyArray<BotSkill> | null>;
  /** Adds one of the bot's own skills, or changes the skill that had `previousName`. It fails with an `InvalidSkill` that says why. */
  saveBotSkill(botId: BotId, skill: BotSkill, previousName?: string): Promise<void>;
  deleteBotSkill(botId: BotId, name: string): Promise<void>;
  createBot(
    bot: Pick<Bot, "name" | "instructions" | "color" | "shape"> &
      Partial<Pick<Bot, "projectId">> & { readonly skills?: ReadonlyArray<BotSkill> },
  ): Promise<Bot>;
  updateBot(
    botId: BotId,
    changes: Partial<Pick<Bot, "name" | "instructions" | "color" | "shape">>,
  ): Promise<void>;
  setBotModel(botId: BotId, model: BotModel): Promise<void>;
  setBotUnread(botId: BotId, unread: boolean): Promise<void>;
  /** Pins a bot to the top of the sidebar, or unpins it. */
  setBotPinned(botId: BotId, pinned: boolean): Promise<void>;
  /** Mutes a bot and its clones, or unmutes them. A server that leaves `muted` out of its bots cannot do it. */
  setBotMuted(botId: BotId, muted: boolean): Promise<void>;
  /** Puts the bots of one sidebar group in this order. */
  reorderBots(botIds: ReadonlyArray<BotId>): Promise<void>;
  /** Closes the bot's browser. The bot opens it again when it needs it. */
  stopBrowser(botId: BotId): Promise<void>;
  /** Navigates the bot's browser. `open` takes a URL, `tab` a tab id and `stop` a page's target id. */
  navigateBrowser(botId: BotId, action: BrowserAction, target?: string): Promise<void>;
  duplicateBot(botId: BotId): Promise<Bot>;
  deleteBot(botId: BotId): Promise<void>;
  /** Creates a project. `directory` is an optional path on the host. */
  createProject(name: string, directory: string | null): Promise<Project>;
  renameProject(projectId: string, name: string): Promise<void>;
  /** Changes the directory of a project, or clears it with null. Rejects with `ProjectDirectoryNotFound`. */
  setProjectDirectory(projectId: string, directory: string | null): Promise<void>;
  /** Puts the projects in this order, with Personal after the first `personalIndex` of them. */
  reorderProjects(projectIds: ReadonlyArray<string>, personalIndex: number): Promise<void>;
  /** Deletes a project. Its bots move to no project. */
  deleteProject(projectId: string): Promise<void>;
  setBotProject(botId: BotId, projectId: string | null): Promise<void>;
  /** Uploads raw binary bytes for a bot via `POST /attachments/:botId` and returns the stored attachment metadata. */
  uploadAttachment(
    botId: BotId,
    body: Uint8Array | Blob,
    name: string,
    mediaType: string,
  ): Promise<Attachment>;
  /** Sends the operator's message. `messageId` is the id that the stored copy gets, so the thread can match it to the message it shows while sending. */
  sendMessage(
    botId: BotId,
    messageId: string,
    text: string,
    attachments?: ReadonlyArray<Upload>,
    attachmentIds?: ReadonlyArray<string>,
    /** The message that this one replies to. Offer it only when the `ServerInfo` of the bot's server has `replies`. */
    replyToId?: string,
  ): Promise<void>;
  /**
   * Uploads files and sends the operator's message. Uses raw binary HTTP uploads when the server
   * advertises `binaryUploads`, and falls back to inline base64 over `/rpc` for older servers.
   */
  sendMessageWithFiles(
    botId: BotId,
    messageId: string,
    text: string,
    files: ReadonlyArray<BinaryUpload>,
  ): Promise<void>;
  interruptBot(botId: BotId): Promise<void>;
  /** Kills the bot's Claude process and its child processes after Stop could not end them. */
  forceStopBot(botId: BotId): Promise<void>;
  stopTask(botId: BotId, taskId: string): Promise<void>;
  resolveApproval(botId: BotId, approvalId: string, decision: ApprovalDecision): Promise<void>;
  resolveHandoff(botId: BotId, handoffId: string): Promise<void>;
  /** Lists the other bots of the bot's project that are logged in on the site of a page, latest first. */
  findLogins(botId: BotId, url: string): Promise<ReadonlyArray<LoginSource>>;
  /** Copies another bot's login on the site of a page into the bot's browser. It fails with a `LoginCopyFailed` that says why. */
  copyLogin(botId: BotId, fromBotId: BotId, url: string): Promise<void>;
  resolveLoginRequest(botId: BotId, requestId: string, decision: LoginDecision): Promise<void>;
  /** Fills in the login that the bot asked for, or declines it with `null`. The caller forgets the values after the call. */
  resolveCredentialRequest(
    botId: BotId,
    requestId: string,
    values: { readonly [Field in CredentialField]?: string } | null,
  ): Promise<void>;
  /** Adds a routine. With "clone", a clone of the bot runs it in its own thread. */
  createSchedule(
    botId: BotId,
    cron: string,
    prompt: string,
    place: RoutinePlace,
  ): Promise<Schedule>;
  /** Changes a routine. A move to "clone" makes a new clone that runs it. */
  updateSchedule(id: string, cron: string, prompt: string, place: RoutinePlace): Promise<void>;
  setSchedulePaused(id: string, paused: boolean): Promise<void>;
  deleteSchedule(id: string): Promise<void>;
  getUpdateInfo(): Promise<UpdateInfo>;
  getAccount(): Promise<Account>;
  /**
   * Reads only the metadata and file stats of a pull request for inline cards and links, without
   * diff patches or threads. Falls back to `GetPullRequest` on an older server.
   */
  getPullRequestSummary(botId: BotId, ref: PullRequestRef): Promise<PullRequestSummary>;
  /**
   * Reads a pull request that a bot named, through the gh login of the bot's server. It fails with a
   * `GitHubError`. Each write below posts on GitHub at once and answers with the updated pull request.
   */
  getPullRequest(botId: BotId, ref: PullRequestRef): Promise<PullRequest>;
  replyToPullRequestThread(
    botId: BotId,
    ref: PullRequestRef,
    threadId: string,
    body: string,
  ): Promise<PullRequest>;
  resolvePullRequestThread(
    botId: BotId,
    ref: PullRequestRef,
    threadId: string,
  ): Promise<PullRequest>;
  commentOnPullRequest(botId: BotId, ref: PullRequestRef, body: string): Promise<PullRequest>;
  reviewPullRequest(
    botId: BotId,
    ref: PullRequestRef,
    event: "approve" | "request_changes",
    body: string,
  ): Promise<PullRequest>;
  /** Sends a review with comments on lines of the diff. */
  submitPullRequestReview(
    botId: BotId,
    ref: PullRequestRef,
    event: "approve" | "request_changes" | "comment",
    body: string,
    comments: ReadonlyArray<PullRequestReviewComment>,
  ): Promise<PullRequest>;
  /** Lists the people who can be asked to review the pull request, without its author. */
  listPullRequestReviewerCandidates(
    botId: BotId,
    ref: PullRequestRef,
  ): Promise<ReadonlyArray<GitHubPerson>>;
  requestPullRequestReviewer(
    botId: BotId,
    ref: PullRequestRef,
    login: string,
  ): Promise<PullRequest>;
  setPullRequestFileViewed(
    botId: BotId,
    ref: PullRequestRef,
    path: string,
    viewed: boolean,
  ): Promise<PullRequest>;
  /**
   * Marks a file of a pull request as viewed or not viewed on GitHub without returning the full
   * pull request. Falls back to `SetPullRequestFileViewed` on an older server.
   */
  markPullRequestFileViewed(
    botId: BotId,
    ref: PullRequestRef,
    path: string,
    viewed: boolean,
  ): Promise<{ readonly path: string; readonly viewed: boolean }>;
  /** Follows the server's name, tailnet address and links. It holds `null` until the first value arrives, and stays `null` on a server that is older than linking. */
  readonly server: Store<ServerInfo | null>;
  /** Follows how other devices reach the server over Tailscale. It holds `null` until the first state arrives. */
  readonly remoteAccess: Store<RemoteAccess | null>;
  /** Puts the server on the tailnet or takes it off. The server keeps the choice. */
  setRemoteAccess(enabled: boolean): Promise<void>;
  searchMessages(query: string, limit: number): Promise<ReadonlyArray<MessageHit>>;
  /** Reads the open server streams per kind, and the stream values that arrived since the last read. */
  readStreamCounts(): Pick<ClientDiagnostics, "openStreams" | "streamValues">;
  /** Adds one report to the diagnostics log of the server. */
  reportDiagnostics(report: ClientDiagnostics): Promise<void>;
  /** Adds this phone to the devices that get a notification when a bot finishes. */
  registerPushDevice(token: string): Promise<void>;
  /** Takes this phone out of the devices that get a notification. */
  unregisterPushDevice(token: string): Promise<void>;
  /** Starts every open server stream again from where it is. A stream can stop without an error, for example after the computer sleeps. */
  resubscribe(): void;
  /**
   * Restarts open server streams only when the socket is not connected or the app was hidden for at
   * least `RESUBSCRIBE_AFTER_HIDDEN_MS`. Brief visibility switches on a live socket avoid tearing down
   * and re-subscribing every stream. Returns whether streams were restarted.
   */
  ensureConnected(hiddenMs?: number): boolean;
  /** Installs the latest release on the server, which then restarts. */
  updateServer(): Promise<void>;
  /**
   * Links this server with the server at `url`, so their bots reach each other. Rejects with `LinkFailed`.
   * `linkBack: false` links this side only, as the other server does when it is asked to link back.
   */
  linkServer(url: string, linkBack?: boolean): Promise<void>;
  /** Unlinks this server from the server at `url`. `bothSides` is false when the other server did not answer. */
  unlinkServer(url: string): Promise<{ readonly bothSides: boolean }>;
  dispose(): Promise<void>;
}

class Rpc extends Context.Service<
  Rpc,
  RpcClient.FromGroup<typeof ClotsRpcs, RpcClientError.RpcClientError>
>()("clots/client-runtime/Rpc") {
  static readonly layer = Layer.effect(Rpc, RpcClient.make(ClotsRpcs));
}

type RpcService = Rpc["Service"];

/** How a client connects. Each option falls back to Effect's default. */
export interface ClotsClientOptions {
  /** When the socket opens again after a failure. The default tries at most every 5 seconds, without end. */
  readonly retryPolicy?: RetrySchedule.Schedule<unknown, Socket.SocketError>;
  /** HTTP client used for binary attachment uploads. Defaults to `globalThis.fetch`. */
  readonly fetch?: typeof globalThis.fetch;
  /** How often the RPC socket pings an idle server. Defaults to 20 seconds. */
  readonly pingInterval?: Duration.Input;
  /** Custom WebSocket constructor layer, used in tests instead of the global `WebSocket`. */
  readonly webSocket?: Layer.Layer<Socket.WebSocketConstructor>;
}

/**
 * Connects to a clots server. `origin` is the HTTP origin of the server, for example
 * `https://clots.example.ts.net`. The client uses only the global `WebSocket`, so it runs in a
 * browser and in React Native.
 */
export const makeClotsClient = (origin: string, options: ClotsClientOptions = {}): ClotsClient => {
  const connection = makeStore<ConnectionState>("connecting");
  const baseOrigin = origin.replace(/\/+$/, "");
  const socketUrl = baseOrigin.replace(/^http/, "ws") + RPC_PATH;
  const fetchImpl = options.fetch ?? globalThis.fetch;

  /** Set after a connection sees an unknown-RPC defect for lightweight PR calls; reset on reconnect. */
  let serverLacksPrSummaries = false;

  const hooks = Layer.succeed(RpcClient.ConnectionHooks, {
    onConnect: Effect.sync(() => {
      serverLacksPrSummaries = false;
      connection.set(() => "connected");
    }),
    onDisconnect: Effect.sync(() => connection.set(() => "disconnected")),
  });

  // The protocol owns the socket and opens it again after a failure.
  const protocol = RpcClient.layerProtocolSocket({
    pingInterval: options.pingInterval ?? PING_INTERVAL,
    retryTransientErrors: true,
    ...(options.retryPolicy === undefined ? {} : { retryPolicy: options.retryPolicy }),
  }).pipe(
    Layer.provide([
      Socket.layerWebSocket(socketUrl).pipe(
        Layer.provide(options.webSocket ?? Socket.layerWebSocketConstructorGlobal),
      ),
      RpcSerialization.layerJson,
      hooks,
    ]),
  );
  const runtime = ManagedRuntime.make(Rpc.layer.pipe(Layer.provide(protocol)));

  const call = <A, E>(use: (rpc: RpcService) => Effect.Effect<A, E>) =>
    runtime.runPromise(Effect.flatMap(Effect.service(Rpc), use));

  /** The open streams per kind, for the diagnostics log. */
  const openStreamCounts: Record<string, number> = {};

  /** The stream values per kind that arrived since the last diagnostics report. */
  let streamValueCounts: Record<string, number> = {};

  /** Holds a restart for each stream that a view observes now. */
  const openStreams = new Set<() => void>();

  /**
   * Makes a store that a server stream feeds while a view observes it. A dropped connection ends
   * the stream, so the store subscribes again. `subscribe` reads the current value to resume.
   */
  const makeStreamStore = <T, A>(
    kind: string,
    initial: T,
    subscribe: (rpc: RpcService, current: T) => Stream.Stream<A, unknown>,
    apply: (current: T, value: A) => T,
  ) => {
    let active = false;
    const store: ReturnType<typeof makeStore<T>> = makeStore<T>(initial, (set) => {
      active = true;
      const follow = Effect.service(Rpc).pipe(
        Effect.flatMap((rpc) =>
          Stream.suspend(() => subscribe(rpc, store.get())).pipe(
            Stream.runForEach((value) =>
              Effect.sync(() => {
                streamValueCounts[kind] = (streamValueCounts[kind] ?? 0) + 1;
                set((current) => apply(current, value));
              }),
            ),
          ),
        ),
        // A stop or a restart interrupts the stream, and the connection state already shows a lost server. Only another failure is worth a warning.
        Effect.tapCause((cause) =>
          Cause.hasInterruptsOnly(cause) || connection.get() !== "connected"
            ? Effect.void
            : Effect.logWarning("A server stream failed. It subscribes again.", cause),
        ),
        Effect.ignore,
        Effect.repeat(RetrySchedule.spaced("1 second")),
      );
      let fiber = runtime.runFork(follow);

      /** Restarts the stream. The old stream ends before the new one starts, so an old event cannot arrive after a new one. */
      const restart = () => {
        const previous = fiber;
        fiber = runtime.runFork(Fiber.interrupt(previous).pipe(Effect.andThen(follow)));
      };
      openStreams.add(restart);
      openStreamCounts[kind] = (openStreamCounts[kind] ?? 0) + 1;

      return () => {
        active = false;
        openStreams.delete(restart);
        openStreamCounts[kind] = (openStreamCounts[kind] ?? 1) - 1;
        void runtime.runFork(Fiber.interrupt(fiber));
      };
    });

    return { ...store, isActive: () => active };
  };

  const bots = makeStreamStore<ReadonlyArray<BotSummary>, ReadonlyArray<BotSummary>>(
    "bots",
    [],
    (rpc) => rpc.WatchBots(),
    (_, list) => list,
  );

  const projectList = makeStreamStore<ProjectList, ProjectList>(
    "projects",
    { projects: [], personalIndex: 0 },
    (rpc) => rpc.WatchProjects(),
    (_, list) => list,
  );
  // One stream feeds both stores, so the projects and the place of Personal always change together.
  const projects: Store<ReadonlyArray<Project>> = {
    get: () => projectList.get().projects,
    subscribe: projectList.subscribe,
  };
  const personalIndex: Store<number> = {
    get: () => projectList.get().personalIndex,
    subscribe: projectList.subscribe,
  };

  const remoteAccess = makeStreamStore<RemoteAccess | null, RemoteAccess>(
    "remoteAccess",
    null,
    (rpc) => rpc.WatchRemoteAccess(),
    (_, state) => state,
  );

  const server = makeStreamStore<ServerInfo | null, ServerInfo>(
    "server",
    null,
    (rpc) => rpc.WatchServer(),
    (_, info) => info,
  );

  /**
   * Checks whether the connected server can handle lightweight PR RPCs. Once `WatchServer` reports,
   * its capability flag decides; before then, we try once and remember if the server rejects it.
   */
  const supportsPullRequestSummaries = () => {
    const info = server.get();
    if (info !== null) {
      return info.pullRequestSummaries === true;
    }

    return !serverLacksPrSummaries;
  };

  const makeThreadStore = (botId: BotId) =>
    makeStreamStore(
      "thread",
      emptyThread,
      (rpc, current) =>
        Stream.concat(
          Stream.succeed({ _tag: "Subscribed" } as const),
          rpc.SubscribeThread({ botId, afterSequence: current.lastSequence }),
        ),
      applyThreadEvent,
    );

  const threadStore = (botId: BotId) => {
    const existing = threads.get(botId);
    if (existing !== undefined) {
      return existing;
    }

    const store = makeThreadStore(botId);
    threads.set(botId, store);

    return store;
  };

  const threads = new Map<BotId, ReturnType<typeof makeThreadStore>>();
  const schedules = new Map<BotId, Store<ReadonlyArray<Schedule> | null>>();
  const skills = new Map<BotId, Store<ReadonlyArray<Skill>>>();
  const botSkills = new Map<BotId, Store<ReadonlyArray<BotSkill> | null>>();

  const loadOlderMessages = async (botId: BotId): Promise<void> => {
    const store = threadStore(botId);
    const oldest = store.get().messages[0];

    if (oldest === undefined || oldest.sequence <= 1) {
      return;
    }

    const older = await call((rpc) =>
      rpc.GetMessages({ botId, beforeSequence: oldest.sequence, limit: OLDER_PAGE_SIZE }),
    );
    // Two loads can ask for the same messages, and only the first one adds them.
    const stillOldest = store.get().messages[0] === oldest;

    if (stillOldest) {
      store.set((current) => ({ ...current, messages: [...older, ...current.messages] }));
    }
  };

  const uploadAttachment = async (
    botId: BotId,
    body: Uint8Array | Blob,
    name: string,
    mediaType: string,
  ): Promise<Attachment> => {
    const url = `${baseOrigin}${ATTACHMENTS_PATH}/${encodeURIComponent(botId)}?name=${encodeURIComponent(name)}`;
    const response = await fetchImpl(url, {
      method: "POST",
      headers: { "content-type": mediaType || "application/octet-stream" },
      body: toRequestBody(body),
    });

    if (!response.ok) {
      throw new Error(`Attachment upload failed (${response.status})`);
    }

    return (await response.json()) as Attachment;
  };

  /** Lets one message of a bot go at a time, so messages that wait for the connection arrive in their order. */
  const sendTurns = new Map<BotId, Semaphore.Semaphore>();

  const sendTurnOf = (botId: BotId) => {
    const turn = sendTurns.get(botId) ?? Semaphore.makeUnsafe(1);
    sendTurns.set(botId, turn);

    return turn;
  };

  /**
   * Sends a message, and sends it again after a lost connection until the server answers. The server
   * stores a message id only once, so a message whose answer got lost does not arrive twice.
   */
  const sendMessage = (
    botId: BotId,
    messageId: string,
    text: string,
    attachments: ReadonlyArray<Upload> = [],
    attachmentIds?: ReadonlyArray<string>,
    replyToId?: string,
  ) =>
    call((rpc) =>
      rpc
        .SendMessage({
          botId,
          messageId,
          text,
          attachments,
          ...(attachmentIds === undefined || attachmentIds.length === 0 ? {} : { attachmentIds }),
          ...(replyToId === undefined ? {} : { replyToId }),
        })
        .pipe(
          Effect.retry({ while: lostConnection, schedule: RetrySchedule.spaced("1 second") }),
          sendTurnOf(botId).withPermit,
        ),
    );

  const sendMessageWithFiles = async (
    botId: BotId,
    messageId: string,
    text: string,
    files: ReadonlyArray<BinaryUpload>,
  ) => {
    if (files.length === 0) {
      await sendMessage(botId, messageId, text, []);

      return;
    }

    if (server.get()?.binaryUploads === true) {
      const uploaded = await Promise.all(
        files.map((file) => uploadAttachment(botId, file.bytes, file.name, file.mediaType)),
      );
      await sendMessage(
        botId,
        messageId,
        text,
        [],
        uploaded.map((attachment) => attachment.id),
      );

      return;
    }

    // Older servers lack the binary upload route, so fall back to inline base64 over `/rpc`.
    const uploads: ReadonlyArray<Upload> = files.map((file) => ({
      name: file.name,
      mediaType: file.mediaType || "application/octet-stream",
      data: encodeBase64(file.bytes),
    }));
    await sendMessage(botId, messageId, text, uploads);
  };

  const seedThread = (botId: BotId, cached: ReadonlyArray<Message>, cachedAt: number): boolean => {
    const store = threadStore(botId);
    // Avoid racing an active subscription or notifying mounted listeners mid-render.
    if (store.isActive()) {
      return false;
    }

    const current = store.get();
    const seeded = seedThreadState(current, botId, cached, cachedAt, Date.now());
    if (seeded === current) {
      return false;
    }

    store.set(() => seeded);

    return true;
  };

  const resubscribe = () => {
    for (const restart of openStreams) {
      restart();
    }
  };

  return {
    connection,
    bots,
    projects,
    personalIndex,
    server,

    thread: threadStore,
    seedThread,

    loadOlderMessages,

    readMessages: (botId, place, limit) =>
      call((rpc) => rpc.GetMessages({ botId, ...place, limit })),

    viewBot: (botId, focused) => {
      const openView = (isFocused: boolean) => {
        // A dropped connection ends the view, so the client views the bot again.
        const fiber = runtime.runFork(
          Effect.service(Rpc).pipe(
            Effect.flatMap((rpc) => Stream.runDrain(rpc.ViewBot({ botId, focused: isFocused }))),
            Effect.ignore,
            Effect.repeat(RetrySchedule.spaced("1 second")),
          ),
        );

        return () => void runtime.runFork(Fiber.interrupt(fiber));
      };

      // The focused view comes next to the plain one, so the bot has a viewer at each moment.
      const closeView = openView(false);
      let closeFocusedView: (() => void) | undefined;

      const followFocus = () => {
        if (!focused.get()) {
          closeFocusedView?.();
          closeFocusedView = undefined;

          return;
        }

        closeFocusedView ??= openView(true);
      };

      const stopFollowing = focused.subscribe(followFocus);
      followFocus();

      return () => {
        stopFollowing();
        closeFocusedView?.();
        closeView();
      };
    },

    schedules: (botId) => {
      const existing = schedules.get(botId);
      if (existing !== undefined) {
        return existing;
      }

      const store = makeStreamStore<ReadonlyArray<Schedule> | null, ReadonlyArray<Schedule>>(
        "schedules",
        null,
        (rpc) => rpc.WatchSchedules({ botId }),
        (_, list) => list,
      );
      schedules.set(botId, store);

      return store;
    },

    skills: (botId) => {
      const existing = skills.get(botId);
      if (existing !== undefined) {
        return existing;
      }

      const store = makeStreamStore<ReadonlyArray<Skill>, ReadonlyArray<Skill>>(
        "skills",
        [],
        (rpc) => rpc.WatchSkills({ botId }),
        (_, list) => list,
      );
      skills.set(botId, store);

      return store;
    },

    botSkills: (botId) => {
      const existing = botSkills.get(botId);
      if (existing !== undefined) {
        return existing;
      }

      const store = makeStreamStore<ReadonlyArray<BotSkill> | null, ReadonlyArray<BotSkill>>(
        "botSkills",
        null,
        (rpc) => rpc.WatchBotSkills({ botId }),
        (_, list) => list,
      );
      botSkills.set(botId, store);

      return store;
    },

    saveBotSkill: (botId, skill, previousName) =>
      call((rpc) =>
        rpc.SaveBotSkill({ botId, skill, ...(previousName === undefined ? {} : { previousName }) }),
      ),
    deleteBotSkill: (botId, name) => call((rpc) => rpc.DeleteBotSkill({ botId, name })),

    createBot: (bot) => call((rpc) => rpc.CreateBot(bot)),
    updateBot: (botId, changes) => call((rpc) => rpc.UpdateBot({ botId, ...changes })),
    createProject: (name, directory) => call((rpc) => rpc.CreateProject({ name, directory })),
    renameProject: (projectId, name) => call((rpc) => rpc.RenameProject({ projectId, name })),
    setProjectDirectory: (projectId, directory) =>
      call((rpc) => rpc.SetProjectDirectory({ projectId, directory })),
    reorderProjects: (projectIds, personalIndex) =>
      call((rpc) => rpc.ReorderProjects({ projectIds, personalIndex })),
    deleteProject: (projectId) => call((rpc) => rpc.DeleteProject({ projectId })),
    setBotProject: (botId, projectId) => call((rpc) => rpc.SetBotProject({ botId, projectId })),
    setBotModel: (botId, model) => call((rpc) => rpc.SetBotModel({ botId, model })),
    setBotUnread: (botId, unread) => call((rpc) => rpc.SetBotUnread({ botId, unread })),
    setBotPinned: (botId, pinned) => call((rpc) => rpc.SetBotPinned({ botId, pinned })),
    setBotMuted: (botId, muted) => call((rpc) => rpc.SetBotMuted({ botId, muted })),
    reorderBots: (botIds) => call((rpc) => rpc.ReorderBots({ botIds })),
    stopBrowser: (botId) => call((rpc) => rpc.StopBrowser({ botId })),
    navigateBrowser: (botId, action, target) =>
      call((rpc) =>
        rpc.NavigateBrowser({ botId, action, ...(target === undefined ? {} : { target }) }),
      ),
    duplicateBot: (botId) => call((rpc) => rpc.DuplicateBot({ botId })),
    deleteBot: (botId) => call((rpc) => rpc.DeleteBot({ botId })),
    uploadAttachment,
    sendMessage,
    sendMessageWithFiles,
    interruptBot: (botId) => call((rpc) => rpc.InterruptBot({ botId })),
    forceStopBot: (botId) => call((rpc) => rpc.ForceStopBot({ botId })),
    stopTask: (botId, taskId) => call((rpc) => rpc.StopTask({ botId, taskId })),
    resolveApproval: (botId, approvalId, decision) =>
      call((rpc) => rpc.ResolveApproval({ botId, approvalId, decision })),
    resolveHandoff: (botId, handoffId) => call((rpc) => rpc.ResolveHandoff({ botId, handoffId })),
    findLogins: (botId, url) => call((rpc) => rpc.FindLogins({ botId, url })),
    copyLogin: (botId, fromBotId, url) => call((rpc) => rpc.CopyLogin({ botId, fromBotId, url })),
    resolveLoginRequest: (botId, requestId, decision) =>
      call((rpc) => rpc.ResolveLoginRequest({ botId, requestId, decision })),
    resolveCredentialRequest: (botId, requestId, values) =>
      call((rpc) =>
        rpc.ResolveCredentialRequest({
          botId,
          requestId,
          values:
            values === null
              ? null
              : Object.fromEntries(
                  Object.entries(values).map(([field, value]) => [field, Redacted.make(value)]),
                ),
        }),
      ),
    createSchedule: (botId, cron, prompt, place) =>
      call((rpc) => rpc.CreateSchedule({ botId, cron, prompt, place })),
    updateSchedule: (id, cron, prompt, place) =>
      call((rpc) => rpc.UpdateSchedule({ id, cron, prompt, place })),
    setSchedulePaused: (id, paused) => call((rpc) => rpc.SetSchedulePaused({ id, paused })),
    deleteSchedule: (id) => call((rpc) => rpc.DeleteSchedule({ id })),
    getUpdateInfo: () => call((rpc) => rpc.GetUpdateInfo()),
    getAccount: () => call((rpc) => rpc.GetAccount()),
    // The server's own gh login answers, so the bot only picks the server, in `Servers`.
    getPullRequestSummary: (_botId, ref) =>
      call((rpc) => {
        const fallback = () => rpc.GetPullRequest({ ref }).pipe(Effect.map(summarizePullRequest));

        return supportsPullRequestSummaries()
          ? withUnknownRpcFallback(
              "GetPullRequestSummary",
              () => rpc.GetPullRequestSummary({ ref }),
              fallback,
              () => {
                serverLacksPrSummaries = true;
              },
            )
          : fallback();
      }),
    getPullRequest: (_botId, ref) => call((rpc) => rpc.GetPullRequest({ ref })),
    replyToPullRequestThread: (_botId, ref, threadId, body) =>
      call((rpc) => rpc.ReplyToPullRequestThread({ ref, threadId, body })),
    resolvePullRequestThread: (_botId, ref, threadId) =>
      call((rpc) => rpc.ResolvePullRequestThread({ ref, threadId })),
    commentOnPullRequest: (_botId, ref, body) =>
      call((rpc) => rpc.CommentOnPullRequest({ ref, body })),
    reviewPullRequest: (_botId, ref, event, body) =>
      call((rpc) => rpc.ReviewPullRequest({ ref, event, body })),
    submitPullRequestReview: (_botId, ref, event, body, comments) =>
      call((rpc) => rpc.SubmitPullRequestReview({ ref, event, body, comments })),
    listPullRequestReviewerCandidates: (_botId, ref) =>
      call((rpc) => rpc.ListPullRequestReviewerCandidates({ ref })),
    requestPullRequestReviewer: (_botId, ref, login) =>
      call((rpc) => rpc.RequestPullRequestReviewer({ ref, login })),
    setPullRequestFileViewed: (_botId, ref, path, viewed) =>
      call((rpc) => rpc.SetPullRequestFileViewed({ ref, path, viewed })),
    markPullRequestFileViewed: (_botId, ref, path, viewed) =>
      call((rpc) => {
        const fallback = () =>
          rpc.SetPullRequestFileViewed({ ref, path, viewed }).pipe(Effect.as({ path, viewed }));

        return supportsPullRequestSummaries()
          ? withUnknownRpcFallback(
              "MarkPullRequestFileViewed",
              () => rpc.MarkPullRequestFileViewed({ ref, path, viewed }),
              fallback,
              () => {
                serverLacksPrSummaries = true;
              },
            )
          : fallback();
      }),
    remoteAccess,
    // The answer holds the new state, so the store shows it before the next report of the stream.
    setRemoteAccess: (enabled) =>
      call((rpc) => rpc.SetRemoteAccess({ enabled })).then((state) =>
        remoteAccess.set(() => state),
      ),
    searchMessages: (query, limit) => call((rpc) => rpc.SearchMessages({ query, limit })),
    resubscribe,
    ensureConnected: (hiddenMs = 0) => {
      if (connection.get() === "connected" && hiddenMs < RESUBSCRIBE_AFTER_HIDDEN_MS) {
        return false;
      }

      resubscribe();

      return true;
    },
    readStreamCounts: () => {
      const streamValues = streamValueCounts;
      streamValueCounts = {};

      return { openStreams: { ...openStreamCounts }, streamValues };
    },
    reportDiagnostics: (report) => call((rpc) => rpc.ReportDiagnostics({ report })),
    registerPushDevice: (token) => call((rpc) => rpc.RegisterPushDevice({ token })),
    unregisterPushDevice: (token) => call((rpc) => rpc.UnregisterPushDevice({ token })),
    updateServer: () => call((rpc) => rpc.UpdateServer()),
    linkServer: (url, linkBack) =>
      call((rpc) => rpc.LinkServer(linkBack === undefined ? { url } : { url, linkBack })),
    unlinkServer: (url) => call((rpc) => rpc.UnlinkServer({ url })),
    dispose: () => runtime.dispose(),
  };
};
