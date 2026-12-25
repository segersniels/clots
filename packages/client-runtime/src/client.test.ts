import {
  ATTACHMENTS_PATH,
  RPC_PATH,
  type Attachment,
  type BotId,
  type Message,
  type ServerInfo,
  type ThreadEvent,
  type Upload,
} from "@clots/contracts";
import { expect, test } from "bun:test";
import { Layer } from "effect";
import { Socket } from "effect/socket";

import { makeClotsClient } from "./client.ts";
import { emptyThread, SEED_MAX_AGE_MS } from "./thread.ts";
import { makeVisibilityResubscriber, RESUBSCRIBE_AFTER_HIDDEN_MS } from "./visibility.ts";

/** Recorded `SendMessage` payload and raw WebSocket frame size observed by the test server. */
interface RecordedSend {
  readonly frameBytes: number;
  readonly payload: {
    readonly botId: string;
    readonly messageId: string;
    readonly text: string;
    readonly attachments: ReadonlyArray<Upload>;
    readonly attachmentIds?: ReadonlyArray<string>;
  };
}

/** Recorded HTTP binary upload observed by the test server. */
interface RecordedUpload {
  readonly botId: string;
  readonly name: string;
  readonly mediaType: string;
  readonly bytes: Uint8Array;
  readonly attachment: Attachment;
}

/** Starts a lightweight test server speaking the clots `/rpc` JSON protocol and `POST /attachments/:botId`. */
const startMockServer = (serverInfo: ServerInfo, bots: ReadonlyArray<unknown> = []) => {
  const uploads: Array<RecordedUpload> = [];
  const sends: Array<RecordedSend> = [];

  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request, bunServer) {
      const url = new URL(request.url);
      if (url.pathname === RPC_PATH && bunServer.upgrade(request)) {
        return undefined;
      }

      if (request.method === "POST" && url.pathname.startsWith(`${ATTACHMENTS_PATH}/`)) {
        const botId = decodeURIComponent(url.pathname.slice(ATTACHMENTS_PATH.length + 1));
        const name = url.searchParams.get("name") ?? "file";
        const mediaType = request.headers.get("content-type") ?? "application/octet-stream";
        const bytes = new Uint8Array(await request.arrayBuffer());
        const attachment: Attachment = {
          id: crypto.randomUUID(),
          name,
          mediaType,
          size: bytes.byteLength,
        };
        uploads.push({ botId, name, mediaType, bytes, attachment });

        return Response.json(attachment, { status: 201 });
      }

      return new Response("Not Found", { status: 404 });
    },
    websocket: {
      message(ws, raw) {
        const text = typeof raw === "string" ? raw : new TextDecoder().decode(raw);
        const frameBytes = new TextEncoder().encode(text).byteLength;
        const message = JSON.parse(text) as {
          readonly _tag: string;
          readonly id?: string | number;
          readonly tag?: string;
          readonly payload?: unknown;
        };

        if (message._tag === "Request" && message.tag === "WatchServer") {
          ws.send(
            JSON.stringify({
              _tag: "Chunk",
              requestId: message.id,
              values: [serverInfo],
            }),
          );

          return;
        }

        if (message._tag === "Request" && message.tag === "WatchBots") {
          ws.send(JSON.stringify({ _tag: "Chunk", requestId: message.id, values: [bots] }));

          return;
        }

        if (message._tag === "Request" && message.tag === "SendMessage") {
          sends.push({
            frameBytes,
            payload: message.payload as RecordedSend["payload"],
          });
          ws.send(
            JSON.stringify({
              _tag: "Exit",
              requestId: message.id,
              exit: { _tag: "Success", value: null },
            }),
          );
        }
      },
    },
  });

  return {
    origin: `http://127.0.0.1:${server.port}`,
    uploads,
    sends,
    stop: () => server.stop(true),
  };
};

/** Waits until the client's `server` store receives the first `ServerInfo` snapshot. */
const waitForServerInfo = (client: ReturnType<typeof makeClotsClient>) =>
  new Promise<ServerInfo>((resolve, reject) => {
    const timer = setTimeout(() => {
      stop();
      reject(new Error("Timed out waiting for ServerInfo"));
    }, 5000);
    const stop = client.server.subscribe(() => {
      const info = client.server.get();
      if (info !== null) {
        clearTimeout(timer);
        stop();
        resolve(info);
      }
    });

    const current = client.server.get();
    if (current !== null) {
      clearTimeout(timer);
      stop();
      resolve(current);
    }
  });

test("sendMessageWithFiles uploads raw binary over HTTP when binaryUploads is true and saves ~25% wire bytes vs base64", async () => {
  const payload = new Uint8Array(24 * 1024);
  for (let i = 0; i < payload.length; i += 1) {
    payload[i] = (i * 17 + 3) & 0xff;
  }

  // 1. Server with binaryUploads: true -> HTTP raw binary upload + attachmentIds on SendMessage.
  const binaryServer = startMockServer({
    name: "modern",
    links: [],
    setsProjectDirectory: true,
    binaryUploads: true,
  });
  const binaryClient = makeClotsClient(binaryServer.origin);

  // 2. Older server without binaryUploads -> legacy base64 Upload over /rpc.
  const legacyServer = startMockServer({
    name: "legacy",
    links: [],
    setsProjectDirectory: true,
  });
  const legacyClient = makeClotsClient(legacyServer.origin);

  try {
    const stopBinarySub = binaryClient.server.subscribe(() => {});
    const stopLegacySub = legacyClient.server.subscribe(() => {});
    await Promise.all([waitForServerInfo(binaryClient), waitForServerInfo(legacyClient)]);

    const botId = "bot-1" as BotId;
    const file = { name: "capture.bin", mediaType: "application/octet-stream", bytes: payload };

    await binaryClient.sendMessageWithFiles(botId, crypto.randomUUID(), "binary upload", [file]);
    await legacyClient.sendMessageWithFiles(botId, crypto.randomUUID(), "legacy upload", [file]);

    stopBinarySub();
    stopLegacySub();

    // Binary path: raw HTTP upload with exact bytes, tiny RPC frame referencing only attachmentIds.
    expect(binaryServer.uploads).toHaveLength(1);
    expect(binaryServer.uploads[0]!.botId).toBe(botId);
    expect(binaryServer.uploads[0]!.name).toBe("capture.bin");
    expect(binaryServer.uploads[0]!.mediaType).toBe("application/octet-stream");
    expect(binaryServer.uploads[0]!.bytes).toEqual(payload);
    expect(binaryServer.sends).toHaveLength(1);
    expect(binaryServer.sends[0]!.payload.attachments).toEqual([]);
    expect(binaryServer.sends[0]!.payload.attachmentIds).toEqual([
      binaryServer.uploads[0]!.attachment.id,
    ]);

    // Legacy fallback: zero HTTP uploads, full base64 payload over /rpc.
    expect(legacyServer.uploads).toHaveLength(0);
    expect(legacyServer.sends).toHaveLength(1);
    expect(legacyServer.sends[0]!.payload.attachmentIds).toBeUndefined();
    expect(legacyServer.sends[0]!.payload.attachments).toHaveLength(1);
    const decoded = Uint8Array.from(
      Buffer.from(legacyServer.sends[0]!.payload.attachments[0]!.data, "base64"),
    );
    expect(decoded).toEqual(payload);

    // Total wire bytes for raw binary (HTTP body + small RPC JSON) are ~25% smaller than base64 over RPC.
    const binaryTotalBytes =
      binaryServer.uploads[0]!.bytes.byteLength + binaryServer.sends[0]!.frameBytes;
    const legacyTotalBytes = legacyServer.sends[0]!.frameBytes;
    expect(binaryTotalBytes).toBeLessThan(legacyTotalBytes * 0.78);
    expect(binaryServer.sends[0]!.frameBytes).toBeLessThan(512);
  } finally {
    await Promise.all([binaryClient.dispose(), legacyClient.dispose()]);
    binaryServer.stop();
    legacyServer.stop();
  }
});

test("sendMessageWithFiles falls back to base64 when binaryUploads is explicitly false", async () => {
  const payload = new TextEncoder().encode("fallback payload");
  const server = startMockServer({
    name: "disabled",
    links: [],
    binaryUploads: false,
  });
  const client = makeClotsClient(server.origin);

  try {
    const stopSub = client.server.subscribe(() => {});
    await waitForServerInfo(client);

    await client.sendMessageWithFiles("bot-2" as BotId, crypto.randomUUID(), "hi", [
      { name: "note.txt", mediaType: "text/plain", bytes: payload },
    ]);
    stopSub();

    expect(server.uploads).toHaveLength(0);
    expect(server.sends).toHaveLength(1);
    expect(server.sends[0]!.payload.attachmentIds).toBeUndefined();
    expect(server.sends[0]!.payload.attachments).toHaveLength(1);
    expect(
      new TextDecoder().decode(
        Buffer.from(server.sends[0]!.payload.attachments[0]!.data, "base64"),
      ),
    ).toBe("fallback payload");
  } finally {
    await client.dispose();
    server.stop();
  }
});

const message = (botId: BotId, sequence: number, text: string): Message => ({
  id: `m-${sequence}`,
  botId,
  sequence,
  role: sequence % 2 === 1 ? "user" : "assistant",
  text,
  attachments: [],
  steps: [],
  createdAt: sequence * 1000,
});

interface RpcRequestFrame {
  readonly _tag: "Request";
  readonly id: string;
  readonly tag: string;
  readonly payload: Record<string, unknown>;
}

/**
 * In-memory WebSocket harness for testing `makeClotsClient` end to end without opening a network
 * socket. Records decoded RPC request frames and lets tests emit RPC stream chunks or drop the socket.
 */
const makeFakeSocketLayer = () => {
  type EventType = "open" | "message" | "error" | "close";
  type Listener = (event: Socket.WebSocketEvent) => void;

  const requests: Array<RpcRequestFrame> = [];
  let activeSocket:
    | {
        emit(type: EventType, event: Socket.WebSocketEvent): void;
        drop(): void;
      }
    | undefined;

  const sendFrames = (frames: ReadonlyArray<Record<string, unknown>>) => {
    activeSocket?.emit("message", { data: JSON.stringify(frames) });
  };

  const layer = Layer.succeed(Socket.WebSocketConstructor)(() => {
    const listeners = new Map<EventType, Set<Listener>>([
      ["open", new Set()],
      ["message", new Set()],
      ["error", new Set()],
      ["close", new Set()],
    ]);
    let readyState = 0;

    const emit = (type: EventType, event: Socket.WebSocketEvent) => {
      for (const listener of Array.from(listeners.get(type) ?? [])) {
        listener(event);
      }
    };

    const ws: Socket.WebSocketLike = {
      get readyState() {
        return readyState;
      },
      addEventListener(type, listener, options) {
        const wrapped: Listener = options?.once
          ? (event) => {
              listeners.get(type)?.delete(wrapped);
              listener(event);
            }
          : listener;
        listeners.get(type)?.add(wrapped);
      },
      removeEventListener(type, listener) {
        listeners.get(type)?.delete(listener);
      },
      close(code = 1000, reason = "") {
        if (readyState === 3) {
          return;
        }

        readyState = 3;
        emit("close", { code, reason });
      },
      send(data) {
        const raw = typeof data === "string" ? data : new TextDecoder().decode(data);
        const parsed = JSON.parse(raw) as Record<string, unknown> | Array<Record<string, unknown>>;
        const frames = Array.isArray(parsed) ? parsed : [parsed];
        for (const frame of frames) {
          if (frame._tag === "Request") {
            requests.push(frame as unknown as RpcRequestFrame);
          }
        }
      },
    };

    activeSocket = {
      emit,
      drop: () => {
        readyState = 3;
        emit("close", { code: 1006, reason: "dropped" });
      },
    };

    queueMicrotask(() => {
      if (readyState === 0) {
        readyState = 1;
        emit("open", {});
      }
    });

    return ws;
  });

  return {
    layer,
    requests,
    sendChunk: (requestId: string, values: ReadonlyArray<ThreadEvent | ReadonlyArray<unknown>>) =>
      sendFrames([{ _tag: "Chunk", requestId, values }]),
    /** Answers a call with success. */
    succeed: (requestId: string) =>
      sendFrames([{ _tag: "Exit", requestId, exit: { _tag: "Success", value: null } }]),
    drop: () => activeSocket?.drop(),
  };
};

const waitUntil = async (predicate: () => boolean, timeoutMs = 1500) => {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) {
      throw new Error("Timed out waiting for condition");
    }

    await new Promise((resolve) => setTimeout(resolve, 10));
  }
};

test("seedThread rejects a cache that is too old, so SubscribeThread asks for one page", async () => {
  const botId = "bot-1" as BotId;
  const socket = makeFakeSocketLayer();
  const client = makeClotsClient("http://localhost:4587", { webSocket: socket.layer });

  try {
    const cached = [message(botId, 10, "cached one"), message(botId, 11, "cached two")];
    expect(client.seedThread(botId, cached, Date.now() - SEED_MAX_AGE_MS - 1000)).toBe(false);

    const store = client.thread(botId);
    expect(store.get().lastSequence).toBe(0);

    const unsubscribe = store.subscribe(() => {});

    await waitUntil(() => socket.requests.some((request) => request.tag === "SubscribeThread"));
    const subscribe = socket.requests.find((request) => request.tag === "SubscribeThread")!;
    expect(subscribe.payload).toEqual({ botId, afterSequence: 0 });

    unsubscribe();
  } finally {
    await client.dispose();
  }
});

test("seedThread sets lastSequence, sends afterSequence > 0 on SubscribeThread, and merges subsequent messages", async () => {
  const botId = "bot-1" as BotId;
  const socket = makeFakeSocketLayer();
  const client = makeClotsClient("http://localhost:4587", { webSocket: socket.layer });

  try {
    const cached = [message(botId, 10, "cached one"), message(botId, 11, "cached two")];
    expect(client.seedThread(botId, cached, Date.now())).toBe(true);

    const store = client.thread(botId);
    expect(store.get().messages).toEqual(cached);
    expect(store.get().lastSequence).toBe(11);
    expect(store.get().synced).toBe(false);

    const unsubscribe = store.subscribe(() => {});

    // Seeding while subscribed or already seeded is rejected.
    expect(client.seedThread(botId, [message(botId, 20, "ignored")], Date.now())).toBe(false);

    await waitUntil(() => socket.requests.some((request) => request.tag === "SubscribeThread"));
    const subscribe = socket.requests.find((request) => request.tag === "SubscribeThread")!;
    expect(subscribe.payload).toEqual({ botId, afterSequence: 11 });

    const next = message(botId, 12, "arrived while closed");
    socket.sendChunk(subscribe.id, [
      { _tag: "Message", message: next },
      { _tag: "Live", state: emptyThread.live },
    ]);

    await waitUntil(() => store.get().synced);
    expect(store.get().messages).toEqual([...cached, next]);
    expect(store.get().lastSequence).toBe(12);

    unsubscribe();
  } finally {
    await client.dispose();
  }
});

test("sendMessage waits for the connection to return and sends the messages again in their order", async () => {
  const botId = "bot-1" as BotId;
  const socket = makeFakeSocketLayer();
  const client = makeClotsClient("http://localhost:4587", { webSocket: socket.layer });
  const sends = () => socket.requests.filter((request) => request.tag === "SendMessage");
  const firstId = crypto.randomUUID();
  const secondId = crypto.randomUUID();
  const sentIds = () =>
    sends().map((request) => (request.payload as { readonly messageId: string }).messageId);

  try {
    let settled = 0;
    const settle = () => {
      settled += 1;
    };

    // The connection drops before the answer to the first message, and the second one starts without a connection.
    const first = client.sendMessage(botId, firstId, "one");
    first.then(settle, settle);
    await waitUntil(() => sends().length === 1);
    socket.drop();
    await waitUntil(() => client.connection.get() === "disconnected");
    const second = client.sendMessage(botId, secondId, "two");
    second.then(settle, settle);

    await waitUntil(() => sends().length === 2, 4000);
    expect(settled).toBe(0);
    socket.succeed(sends()[1]!.id);
    await first;

    await waitUntil(() => sends().length === 3, 4000);
    socket.succeed(sends()[2]!.id);
    await second;

    expect(sentIds()).toEqual([firstId, firstId, secondId]);
  } finally {
    await client.dispose();
  }
});

test("visibility handler skips resubscribe on short switches while connected, and resubscribes after long sleep or disconnect", async () => {
  const socket = makeFakeSocketLayer();
  const client = makeClotsClient("http://localhost:4587", { webSocket: socket.layer });
  let now = 10_000;
  const visibility = makeVisibilityResubscriber({
    onVisible: (hiddenMs) => {
      client.ensureConnected(hiddenMs);
    },
    now: () => now,
  });

  try {
    const unsubscribe = client.bots.subscribe(() => {});
    const watchCount = () =>
      socket.requests.filter((request) => request.tag === "WatchBots").length;

    await waitUntil(() => client.connection.get() === "connected" && watchCount() === 1);

    // Short tab switch (< 30s) while connected does not tear down or resubscribe streams.
    visibility.onHidden();
    now += 5_000;
    visibility.onVisible();
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(watchCount()).toBe(1);

    // Long pause (>= 30s) while connected restarts open streams.
    visibility.onHidden();
    now += RESUBSCRIBE_AFTER_HIDDEN_MS;
    visibility.onVisible();
    await waitUntil(() => watchCount() === 2);

    // Short switch while disconnected restarts streams as well.
    socket.drop();
    await waitUntil(() => client.connection.get() === "disconnected");
    visibility.onHidden();
    now += 1_000;
    expect(client.ensureConnected(1_000)).toBe(true);
    visibility.onVisible();

    unsubscribe();
  } finally {
    await client.dispose();
  }
});

test("a bot in a color that this client does not know shows as gray, and the other bots stay", async () => {
  const bot = {
    id: "bot-1",
    name: "Lead",
    instructions: "",
    color: "white",
    shape: "drop",
    model: "opus",
    projectId: null,
    clonedFrom: null,
    createdAt: 0,
    status: "idle",
    statusLine: "",
    lastMessageAt: null,
    unread: false,
    pinned: false,
  };
  const server = startMockServer({ name: "newer", links: [] }, [
    bot,
    { ...bot, id: "bot-2", color: "a color of a later version" },
  ]);
  const client = makeClotsClient(server.origin);

  try {
    const stop = client.bots.subscribe(() => {});
    for (let tries = 0; tries < 100 && client.bots.get().length === 0; tries += 1) {
      await Bun.sleep(10);
    }

    stop();

    expect(client.bots.get().map(({ color }) => color)).toEqual(["white", "gray"]);
  } finally {
    await client.dispose();
    server.stop();
  }
});
