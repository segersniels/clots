import { BROWSER_STREAM_PATH, ClotsRpcs, RPC_PATH, type BotId } from "@clots/contracts";
import { BunHttpServer } from "@effect/platform-bun";
import { SqliteClient } from "@effect/sql-sqlite-bun";
import { expect, test } from "bun:test";
import { Effect, Layer } from "effect";
import { HttpRouter, HttpServer } from "effect/http";
import { RpcSerialization, RpcServer } from "effect/rpc";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { BotRepository } from "../bots/BotRepository.ts";
import { BotSessions } from "../bots/BotSessions.ts";
import { Peers } from "../bots/Peers.ts";
import { BrowserProxyLayer } from "../browser/BrowserProxy.ts";
import { ClotsConfig } from "../config.ts";
import { MigrationsLayer } from "../persistence/Migrations.ts";
import { ProjectRepository } from "../projects/ProjectRepository.ts";
import { PushDevices } from "../push/PushDevices.ts";
import { ScheduleRepository } from "../schedules/ScheduleRepository.ts";
import { SERVER_WEBSOCKET_OPTIONS } from "../server.ts";
import { Sidecar } from "../sidecar/Sidecar.ts";
import { HandlersLayer } from "./Handlers.ts";

/** Builds a masked client WebSocket text frame per RFC 6455. */
const maskTextFrame = (text: string): Uint8Array => {
  const payload = Buffer.from(text);
  const mask = Buffer.from([0x12, 0x34, 0x56, 0x78]);
  const header =
    payload.length < 126
      ? Buffer.from([0x81, 0x80 | payload.length])
      : Buffer.from([0x81, 0x80 | 126, payload.length >> 8, payload.length & 0xff]);
  const masked = Buffer.alloc(payload.length);
  for (let index = 0; index < payload.length; index += 1) {
    masked[index] = payload[index]! ^ mask[index % 4]!;
  }

  return Buffer.concat([header, mask, masked]);
};

/** Parses complete unmasked server WebSocket frames from a raw TCP byte buffer. */
const parseServerFrames = (buffer: Buffer) => {
  const frames: Array<{ readonly firstByte: number; readonly payloadLength: number }> = [];
  let offset = 0;

  while (offset + 2 <= buffer.length) {
    const firstByte = buffer[offset]!;
    let length = buffer[offset + 1]! & 0x7f;
    let headerSize = 2;

    if (length === 126) {
      if (offset + 4 > buffer.length) {
        break;
      }

      length = buffer.readUInt16BE(offset + 2);
      headerSize = 4;
    } else if (length === 127) {
      if (offset + 10 > buffer.length) {
        break;
      }

      length = Number(buffer.readBigUInt64BE(offset + 2));
      headerSize = 10;
    }

    if (offset + headerSize + length > buffer.length) {
      break;
    }

    frames.push({ firstByte, payloadLength: length });
    offset += headerSize + length;
  }

  return frames;
};

/** Opens a raw TCP WebSocket handshake offering permessage-deflate and collects server frames. */
const probeRawWebSocket = (
  port: number,
  path: string,
  options: { readonly sendAfterOpen?: string; readonly waitFrames: number },
) =>
  new Promise<{
    readonly headers: string;
    readonly frames: ReadonlyArray<{ readonly firstByte: number; readonly payloadLength: number }>;
  }>((resolve, reject) => {
    let raw = Buffer.alloc(0);
    let headers = "";
    let frameBytes = Buffer.alloc(0);
    let settled = false;

    const finish = (socket: { end(): void }) => {
      if (settled) {
        return;
      }

      settled = true;
      clearTimeout(timer);
      socket.end();
      resolve({ headers, frames: parseServerFrames(frameBytes) });
    };

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(new Error(`Timed out waiting for WebSocket frames on ${path}`));
      }
    }, 3000);

    void Bun.connect({
      hostname: "127.0.0.1",
      port,
      socket: {
        open(socket) {
          socket.write(
            [
              `GET ${path} HTTP/1.1`,
              `Host: 127.0.0.1:${port}`,
              "Upgrade: websocket",
              "Connection: Upgrade",
              "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==",
              "Sec-WebSocket-Version: 13",
              "Sec-WebSocket-Extensions: permessage-deflate; client_max_window_bits",
              "",
              "",
            ].join("\r\n"),
          );
        },
        data(socket, data) {
          if (headers === "") {
            raw = Buffer.concat([raw, Buffer.from(data)]);
            const headerEnd = raw.indexOf("\r\n\r\n");
            if (headerEnd === -1) {
              return;
            }

            headers = raw.subarray(0, headerEnd).toString();
            frameBytes = raw.subarray(headerEnd + 4);
            if (options.sendAfterOpen !== undefined) {
              socket.write(maskTextFrame(options.sendAfterOpen));
            }
          } else {
            frameBytes = Buffer.concat([frameBytes, Buffer.from(data)]);
          }

          if (parseServerFrames(frameBytes).length >= options.waitFrames) {
            finish(socket);
          }
        },
        error(_, error) {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            reject(error);
          }
        },
      },
    });
  });

/** Starts a test server with the real RPC and browser routes plus SERVER_WEBSOCKET_OPTIONS. */
const withCompressedServer = <A>(
  use: (info: {
    readonly port: number;
    readonly botId: BotId;
    readonly browserStreamPort: number;
  }) => Promise<A>,
) =>
  Effect.runPromise(
    Effect.gen(function* () {
      const bots = yield* BotRepository;
      // Seed enough bots so a WatchBots snapshot exceeds the 256-byte compression threshold.
      let firstBot: { readonly id: BotId; readonly browserStreamPort: number } | undefined;
      for (let index = 0; index < 4; index += 1) {
        const created = yield* bots.create({
          name: `Bot ${index}`,
          instructions:
            "You are a helpful assistant that monitors repositories and answers questions concisely.",
          color: "blue",
          shape: "drop",
        });
        firstBot ??= { id: created.id, browserStreamPort: created.browserStreamPort };
      }

      const address = yield* HttpServer.addressFormattedWith((each) => Effect.succeed(each));
      const port = Number(new URL(address).port);

      return yield* Effect.promise(() =>
        use({ port, botId: firstBot!.id, browserStreamPort: firstBot!.browserStreamPort }),
      );
    }).pipe(
      Effect.provide(
        (() => {
          const config = Layer.succeed(ClotsConfig, {
            home: mkdtempSync(join(tmpdir(), "clots-ws-test-")),
            port: 0,
            claudePath: "claude",
            webRoot: undefined,
            webDevPort: undefined,
            tailnet: false,
          });
          const services = HandlersLayer.pipe(
            Layer.provideMerge(BotSessions.layer),
            Layer.provideMerge(
              Layer.mergeAll(
                BotRepository.layer,
                ProjectRepository.layer,
                ScheduleRepository.layer,
                PushDevices.layer,
                Layer.mock(Sidecar, {}),
                Layer.mock(Peers, { ownName: "test", bots: () => [], links: () => [] }),
              ),
            ),
            Layer.provide(MigrationsLayer),
            Layer.provide(SqliteClient.layer({ filename: ":memory:" })),
            Layer.provideMerge(config),
          );
          const rpcLayer = RpcServer.layer(ClotsRpcs).pipe(
            Layer.provide(RpcServer.layerProtocolWebsocket({ path: RPC_PATH })),
            Layer.provide(RpcSerialization.layerJson),
          );

          return HttpRouter.serve(Layer.merge(rpcLayer, BrowserProxyLayer), {
            disableLogger: true,
            disableListenLog: true,
          }).pipe(
            Layer.provideMerge(services),
            Layer.provideMerge(
              BunHttpServer.layer({
                hostname: "127.0.0.1",
                port: 0,
                websocket: SERVER_WEBSOCKET_OPTIONS,
              }),
            ),
          );
        })(),
      ),
      Effect.scoped,
    ),
  );

test("/rpc negotiates permessage-deflate, compresses RPC snapshots, and decodes cleanly over WebSocket", async () => {
  await withCompressedServer(async ({ port }) => {
    const watchRequest = JSON.stringify({
      _tag: "Request",
      id: "1",
      tag: "WatchBots",
      payload: null,
      headers: [],
    });

    const probed = await probeRawWebSocket(port, RPC_PATH, {
      sendAfterOpen: watchRequest,
      waitFrames: 1,
    });

    expect(probed.headers.toLowerCase()).toContain("sec-websocket-extensions: permessage-deflate");
    // RSV1 (0x40) is set on a compressed WebSocket text frame (0xc1 = FIN | RSV1 | text).
    expect(probed.frames[0]!.firstByte & 0x40).toBe(0x40);

    // Also verify a standard WebSocket client transparently decompresses the exact RPC payload.
    const decoded = await new Promise<string>((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}${RPC_PATH}`);
      ws.onopen = () => ws.send(watchRequest);
      ws.onmessage = (event) => {
        ws.close();
        resolve(String(event.data));
      };
      ws.onerror = (error) => reject(error);
    });

    expect(decoded).toContain("Bot 0");
    expect(decoded).toContain("Bot 3");
    // The compressed wire frame must be substantially smaller than the decoded JSON text.
    expect(probed.frames[0]!.payloadLength).toBeLessThan(Buffer.byteLength(decoded) * 0.7);
  });
});

test("/browser declines permessage-deflate so JPEG binary frames are sent uncompressed", async () => {
  await withCompressedServer(async ({ port, botId, browserStreamPort }) => {
    const jpegBytes = Buffer.alloc(1024, 0xab);
    const frameMessage = JSON.stringify({
      data: jpegBytes.toString("base64"),
      metadata: { deviceWidth: 1280, deviceHeight: 720 },
      seq: 1,
    });

    // Fake upstream agent-browser WebSocket on the bot's assigned browserStreamPort.
    const upstream = Bun.serve({
      hostname: "127.0.0.1",
      port: browserStreamPort,
      fetch(req, server) {
        return server.upgrade(req) ? undefined : new Response("ok");
      },
      websocket: {
        open(ws) {
          ws.sendText(frameMessage);
        },
        message() {},
      },
    });

    try {
      const probed = await probeRawWebSocket(port, `${BROWSER_STREAM_PATH}/${botId}`, {
        waitFrames: 2,
      });

      expect(probed.headers.toLowerCase()).not.toContain("sec-websocket-extensions:");
      // Frame 0 is details text (opcode 1), frame 1 is JPEG binary (opcode 2); neither has RSV1 set.
      expect(probed.frames[0]!.firstByte).toBe(0x81);
      expect(probed.frames[1]!.firstByte).toBe(0x82);
      expect(probed.frames[1]!.payloadLength).toBe(jpegBytes.length);
    } finally {
      await upstream.stop(true);
    }
  });
});
