import type { BotId, Message, ThreadEvent } from "@clots/contracts";
import { expect, test } from "bun:test";
import { Layer } from "effect";
import { Socket } from "effect/socket";

import { makeClotsClient } from "./client.ts";
import { emptyThread, SEED_MAX_AGE_MS } from "./thread.ts";
import { makeVisibilityResubscriber, RESUBSCRIBE_AFTER_HIDDEN_MS } from "./visibility.ts";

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
