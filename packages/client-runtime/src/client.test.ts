import {
  ATTACHMENTS_PATH,
  RPC_PATH,
  type Attachment,
  type BotId,
  type ServerInfo,
  type Upload,
} from "@clots/contracts";
import { expect, test } from "bun:test";

import { makeClotsClient } from "./client.ts";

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
const startMockServer = (serverInfo: ServerInfo) => {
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
