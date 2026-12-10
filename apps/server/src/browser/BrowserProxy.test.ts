import { BROWSER_STREAM_PATH, BotId } from "@clots/contracts";
import { BunHttpServer } from "@effect/platform-bun";
import { expect, test } from "bun:test";
import { Effect, Duration, Layer } from "effect";
import { HttpRouter, HttpServer } from "effect/http";

import { BotRepository, type StoredBot } from "../bots/BotRepository.ts";
import { BotSessions } from "../bots/BotSessions.ts";
import { devToolsPort } from "./BrowserEnvironment.ts";
import { makeBrowserProxyLayer, trimFrameDetails } from "./BrowserProxy.ts";

/** A message received by the test WebSocket client from BrowserProxy. */
type ClientMessage =
  | { readonly kind: "text"; readonly data: Record<string, unknown> }
  | { readonly kind: "binary"; readonly bytes: Uint8Array };

/** Starts a mock agent-browser WebSocket server and matching mock Chrome DevTools server. */
function startMockBrowser() {
  const upstreamClients = new Set<Bun.ServerWebSocket<undefined>>();
  const upstreamReceived: Array<Record<string, unknown>> = [];
  const upstreamUrls: Array<string> = [];
  let sharpCaptureCount = 0;
  let nextSharpBytes: Uint8Array = new Uint8Array([0xff, 0xd8, 1, 2, 3]);

  // Pick a stream port whose paired DevTools port (+1000) is also free.
  let upstreamServer: ReturnType<typeof Bun.serve> | undefined;
  let devToolsServer: ReturnType<typeof Bun.serve> | undefined;

  for (let attempt = 0; attempt < 20; attempt++) {
    const candidate = Bun.serve<undefined>({
      hostname: "127.0.0.1",
      port: 0,
      fetch(request, server) {
        upstreamUrls.push(request.url);
        if (server.upgrade(request)) {
          return undefined;
        }

        return new Response("upgrade required", { status: 400 });
      },
      websocket: {
        open(ws) {
          upstreamClients.add(ws);
        },
        message(_ws, message) {
          upstreamReceived.push(JSON.parse(String(message)));
        },
        close(ws) {
          upstreamClients.delete(ws);
        },
      },
    });

    const bot = {
      id: BotId.make("scout"),
      browserStreamPort: candidate.port,
      workingDirectory: "/tmp/clots-test-scout",
    } as unknown as StoredBot;

    try {
      devToolsServer = Bun.serve<undefined>({
        hostname: "127.0.0.1",
        port: devToolsPort(bot),
        fetch(request, server) {
          const url = new URL(request.url);

          if (url.pathname === "/json/list") {
            return Response.json([
              { id: "page-1", type: "page", title: "Example", url: "https://example.com" },
            ]);
          }

          if (url.pathname.startsWith("/json/activate/")) {
            return new Response("ok");
          }

          if (url.pathname.startsWith("/devtools/page/") && server.upgrade(request)) {
            return undefined;
          }

          return new Response("not found", { status: 404 });
        },
        websocket: {
          message(ws, raw) {
            const request = JSON.parse(String(raw)) as { id: number; method: string };
            if (request.method === "Page.captureScreenshot") {
              sharpCaptureCount += 1;
              ws.send(
                JSON.stringify({
                  id: request.id,
                  result: { data: Buffer.from(nextSharpBytes).toString("base64") },
                }),
              );
            }
          },
        },
      });
      upstreamServer = candidate;

      break;
    } catch {
      void candidate.stop(true);
    }
  }

  if (upstreamServer === undefined || devToolsServer === undefined) {
    throw new Error("Could not allocate paired mock browser and DevTools ports.");
  }

  const bot = {
    id: BotId.make("scout"),
    browserStreamPort: upstreamServer.port,
    workingDirectory: "/tmp/clots-test-scout",
  } as unknown as StoredBot;

  const sendUpstream = (payload: string) => {
    for (const client of upstreamClients) {
      client.send(payload);
    }
  };

  /** Sends a raw agent-browser frame message with extra CDP metadata fields. */
  const sendFrame = (seq: number, bytes: Uint8Array) =>
    sendUpstream(
      JSON.stringify({
        data: Buffer.from(bytes).toString("base64"),
        metadata: {
          deviceWidth: 1280,
          deviceHeight: 800,
          offsetTop: 0,
          pageScaleFactor: 2,
          scrollOffsetX: 12,
          scrollOffsetY: 34,
          timestamp: 123456.789,
        },
        seq,
        type: "frame",
      }),
    );

  /** Sends a tabs message announcing one active page. */
  const sendTabs = () =>
    sendUpstream(
      JSON.stringify({
        type: "tabs",
        tabs: [
          {
            targetId: "page-1",
            active: true,
            title: "Example",
            url: "https://example.com",
          },
        ],
      }),
    );

  return {
    bot,
    upstreamClients,
    upstreamReceived,
    upstreamUrls,
    sendFrame,
    sendTabs,
    getSharpCaptureCount: () => sharpCaptureCount,
    setSharpBytes: (bytes: Uint8Array) => {
      nextSharpBytes = bytes;
    },
    stop: async () => {
      await upstreamServer.stop(true);
      await devToolsServer.stop(true);
    },
  };
}

/** Runs a test body against a live BrowserProxy server backed by mock upstream and DevTools servers. */
async function withProxy(
  run: (context: {
    readonly address: string;
    readonly mock: ReturnType<typeof startMockBrowser>;
    readonly connect: (query?: string) => Promise<{
      readonly socket: WebSocket;
      readonly messages: Array<ClientMessage>;
      readonly waitFor: (
        predicate: (messages: ReadonlyArray<ClientMessage>) => boolean,
        timeoutMs?: number,
      ) => Promise<void>;
    }>;
  }) => Promise<void>,
) {
  const mock = startMockBrowser();
  const openedSockets: Array<WebSocket> = [];

  try {
    await Effect.runPromise(
      Effect.gen(function* () {
        const address = yield* HttpServer.addressFormattedWith((each) => Effect.succeed(each));

        const connect = async (query = "") => {
          const messages: Array<ClientMessage> = [];
          const waiters: Array<() => void> = [];
          const wsUrl = `${address.replace(/^http/, "ws")}${BROWSER_STREAM_PATH}/${mock.bot.id}${query}`;
          const socket = new WebSocket(wsUrl);
          socket.binaryType = "arraybuffer";
          openedSockets.push(socket);

          socket.addEventListener("message", (event) => {
            if (event.data instanceof ArrayBuffer) {
              messages.push({ kind: "binary", bytes: new Uint8Array(event.data) });
            } else {
              messages.push({ kind: "text", data: JSON.parse(String(event.data)) });
            }

            waiters.forEach((notify) => notify());
          });

          await new Promise<void>((resolve, reject) => {
            socket.addEventListener("open", () => resolve(), { once: true });
            socket.addEventListener("error", () => reject(new Error("WebSocket failed to open.")), {
              once: true,
            });
          });

          // Wait until the proxy has connected to the mock upstream server.
          const deadline = Date.now() + 2000;
          while (mock.upstreamClients.size === 0 && Date.now() < deadline) {
            await Bun.sleep(10);
          }

          const waitFor = async (
            predicate: (received: ReadonlyArray<ClientMessage>) => boolean,
            timeoutMs = 2000,
          ) => {
            if (predicate(messages)) {
              return;
            }

            await new Promise<void>((resolve, reject) => {
              const timer = setTimeout(() => {
                reject(
                  new Error(`Timed out waiting for client messages (${messages.length} seen).`),
                );
              }, timeoutMs);

              const check = () => {
                if (predicate(messages)) {
                  clearTimeout(timer);
                  resolve();
                }
              };

              waiters.push(check);
            });
          };

          return { socket, messages, waitFor };
        };

        yield* Effect.promise(() =>
          run({ address, mock, connect }).finally(() => {
            openedSockets.forEach((socket) => socket.close());
          }),
        );
      }).pipe(
        Effect.provide(
          HttpRouter.serve(makeBrowserProxyLayer({ stillPageMs: 40, pagePollMs: 5000 }), {
            disableLogger: true,
            disableListenLog: true,
          }).pipe(
            Layer.provideMerge(
              BunHttpServer.layer({
                hostname: "127.0.0.1",
                port: 0,
                gracefulShutdownTimeout: Duration.millis(100),
              }),
            ),
            Layer.provide(
              Layer.mock(BotRepository, {
                find: (botId) => Effect.succeed(botId === mock.bot.id ? mock.bot : undefined),
              }),
            ),
            Layer.provide(
              Layer.succeed(BotSessions, {
                watchBrowser: () => Effect.void,
              } as unknown as Effect.Success<typeof BotSessions>),
            ),
          ),
        ),
        Effect.scoped,
      ),
    );
  } finally {
    openedSockets.forEach((socket) => socket.close());
    await mock.stop();
  }
}

/** Filters binary frames from recorded client messages. */
const binaryFrames = (messages: ReadonlyArray<ClientMessage>) =>
  messages.filter(
    (each): each is Extract<ClientMessage, { kind: "binary" }> => each.kind === "binary",
  );

/** Filters frame detail JSON messages from recorded client messages. */
const frameDetails = (messages: ReadonlyArray<ClientMessage>) =>
  messages.filter(
    (each): each is Extract<ClientMessage, { kind: "text" }> =>
      each.kind === "text" && each.data.type === "frame",
  );

test("trimFrameDetails keeps only type, optional seq, and viewport dimensions", () => {
  const raw = {
    seq: 7,
    metadata: {
      deviceWidth: 1280,
      deviceHeight: 800,
      offsetTop: 0,
      pageScaleFactor: 2,
      scrollOffsetX: 10,
      scrollOffsetY: 20,
      timestamp: 999.5,
    },
  };

  expect(JSON.parse(trimFrameDetails(raw, true))).toEqual({
    type: "frame",
    seq: 7,
    metadata: { deviceWidth: 1280, deviceHeight: 800 },
  });

  expect(JSON.parse(trimFrameDetails(raw, false))).toEqual({
    type: "frame",
    metadata: { deviceWidth: 1280, deviceHeight: 800 },
  });
});

test("preview config (sharp: false) suppresses sharp screenshots and trims frame details", async () => {
  await withProxy(async ({ mock, connect }) => {
    const client = await connect("?maxFps=3&sharp=0");
    client.socket.send(JSON.stringify({ type: "config", maxFps: 3, sharp: false }));

    mock.sendTabs();
    const movingFrame = new Uint8Array([10, 20, 30, 40]);
    mock.sendFrame(1, movingFrame);

    await client.waitFor((messages) => binaryFrames(messages).length === 1);
    // Wait longer than stillPageMs to confirm no sharp capture runs.
    await Bun.sleep(120);

    expect(mock.getSharpCaptureCount()).toBe(0);
    expect(binaryFrames(client.messages)).toHaveLength(1);
    expect(Array.from(binaryFrames(client.messages)[0]!.bytes)).toEqual(Array.from(movingFrame));

    const details = frameDetails(client.messages);
    expect(details).toHaveLength(1);
    expect(details[0]!.data).toEqual({
      type: "frame",
      seq: 1,
      metadata: { deviceWidth: 1280, deviceHeight: 800 },
    });

    // Proxy must strip proxy-only fields (`sharp`) before forwarding config upstream.
    expect(mock.upstreamReceived).toContainEqual({ type: "config", maxFps: 3 });
    expect(mock.upstreamUrls[0]).toContain("maxFps=3");
  });
});

test("take-over (sharp: true) sends the sharp picture again after a moving frame replaced it", async () => {
  await withProxy(async ({ mock, connect }) => {
    const sharpA = new Uint8Array([0xff, 0xd8, 11, 22, 33]);
    mock.setSharpBytes(sharpA);

    const client = await connect();
    client.socket.send(JSON.stringify({ type: "config", maxFps: 30, sharp: true }));

    mock.sendTabs();
    mock.sendFrame(1, new Uint8Array([1, 2, 3]));

    // Expect moving frame 1 + sharpA.
    await client.waitFor((messages) => binaryFrames(messages).length === 2);
    expect(mock.getSharpCaptureCount()).toBe(1);
    expect(Array.from(binaryFrames(client.messages)[1]!.bytes)).toEqual(Array.from(sharpA));
    expect(frameDetails(client.messages)[1]!.data).toEqual({
      type: "frame",
      metadata: { deviceWidth: 1280, deviceHeight: 800 },
    });

    // A tooltip shows and hides. The client now shows a soft frame, so the same sharp bytes go out again.
    mock.sendFrame(2, new Uint8Array([4, 5, 6]));
    await client.waitFor((messages) => binaryFrames(messages).length === 4);

    expect(mock.getSharpCaptureCount()).toBe(2);
    expect(Array.from(binaryFrames(client.messages)[3]!.bytes)).toEqual(Array.from(sharpA));
  });
});

test("take-over skips a sharp picture that the client already shows", async () => {
  await withProxy(async ({ mock, connect }) => {
    const sharpA = new Uint8Array([0xff, 0xd8, 11, 22, 33]);
    const sharpB = new Uint8Array([0xff, 0xd8, 44, 55, 66]);
    mock.setSharpBytes(sharpA);

    const client = await connect();
    client.socket.send(JSON.stringify({ type: "config", maxFps: 30, sharp: true }));

    mock.sendTabs();
    mock.sendFrame(1, new Uint8Array([1, 2, 3]));
    await client.waitFor((messages) => binaryFrames(messages).length === 2);

    // Take-over goes off and on while the page is still. No moving frame went out, so the client keeps sharpA.
    client.socket.send(JSON.stringify({ type: "config", maxFps: 3, sharp: false }));
    client.socket.send(JSON.stringify({ type: "config", maxFps: 30, sharp: true }));
    await Bun.sleep(120);

    expect(mock.getSharpCaptureCount()).toBe(2);
    expect(binaryFrames(client.messages)).toHaveLength(2);

    // The page changed without a moving frame, so the new sharp bytes must go out.
    mock.setSharpBytes(sharpB);
    client.socket.send(JSON.stringify({ type: "config", paused: true }));
    client.socket.send(JSON.stringify({ type: "config", paused: false }));
    await client.waitFor((messages) => binaryFrames(messages).length === 3);

    expect(mock.getSharpCaptureCount()).toBe(3);
    expect(Array.from(binaryFrames(client.messages)[2]!.bytes)).toEqual(Array.from(sharpB));
  });
});

test("older clients without explicit sharp infer sharp from maxFps > 10", async () => {
  await withProxy(async ({ mock, connect }) => {
    const sharpA = new Uint8Array([0xff, 0xd8, 99, 88]);
    mock.setSharpBytes(sharpA);

    const client = await connect();
    mock.sendTabs();

    // Older preview client sends maxFps: 10 -> sharp stays off.
    client.socket.send(JSON.stringify({ type: "config", maxFps: 10 }));
    mock.sendFrame(1, new Uint8Array([1, 1, 1]));
    await client.waitFor((messages) => binaryFrames(messages).length === 1);
    await Bun.sleep(120);
    expect(mock.getSharpCaptureCount()).toBe(0);

    // Older take-over client raises maxFps to 30 -> sharp turns on immediately for the still page.
    client.socket.send(JSON.stringify({ type: "config", maxFps: 30 }));
    await client.waitFor((messages) => binaryFrames(messages).length === 2);
    expect(mock.getSharpCaptureCount()).toBe(1);
    expect(Array.from(binaryFrames(client.messages)[1]!.bytes)).toEqual(Array.from(sharpA));
  });
});

test("paused config cancels pending sharp timer and identical moving frames remain deduplicated", async () => {
  await withProxy(async ({ mock, connect }) => {
    const client = await connect();
    client.socket.send(JSON.stringify({ type: "config", maxFps: 30, sharp: true }));
    mock.sendTabs();

    const frameA = new Uint8Array([5, 6, 7, 8]);
    mock.sendFrame(1, frameA);
    await client.waitFor((messages) => binaryFrames(messages).length === 1);

    // Pause immediately before stillPageMs fires; no sharp shot should happen.
    client.socket.send(JSON.stringify({ type: "config", paused: true }));
    await Bun.sleep(120);
    expect(mock.getSharpCaptureCount()).toBe(0);

    // Sending an identical moving frame must be acked upstream without resending bytes to the client.
    mock.sendFrame(2, frameA);
    await Bun.sleep(60);
    expect(binaryFrames(client.messages)).toHaveLength(1);
    expect(mock.upstreamReceived).toContainEqual({ type: "ack", seq: 2 });

    // A paused-only config message must not forward an empty config object upstream.
    expect(mock.upstreamReceived.filter((msg) => msg.type === "config")).toEqual([
      { type: "config", maxFps: 30 },
    ]);
  });
});
