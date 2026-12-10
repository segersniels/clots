import { ATTACHMENTS_PATH, ClotsRpcs, MAX_UPLOAD_BYTES, type Attachment } from "@clots/contracts";
import { BunHttpServer } from "@effect/platform-bun";
import { SqliteClient } from "@effect/sql-sqlite-bun";
import { expect, test } from "bun:test";
import { Effect, Layer, Stream } from "effect";
import { HttpRouter, HttpServer } from "effect/http";
import { RpcTest } from "effect/rpc";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { ClotsConfig } from "../config.ts";
import { MigrationsLayer } from "../persistence/Migrations.ts";
import { ProjectRepository } from "../projects/ProjectRepository.ts";
import { PushDevices } from "../push/PushDevices.ts";
import { HandlersLayer } from "../rpc/Handlers.ts";
import { OriginCheckLayer } from "../rpc/OriginCheck.ts";
import { ScheduleRepository } from "../schedules/ScheduleRepository.ts";
import { Sidecar } from "../sidecar/Sidecar.ts";
import { AttachmentRouteLayer } from "./AttachmentRoute.ts";
import {
  claimUploadedAttachments,
  resolveUploadedAttachment,
  saveAttachment,
} from "./Attachments.ts";
import { BotRepository, type StoredBot } from "./BotRepository.ts";
import { BotSessions } from "./BotSessions.ts";
import { Peers } from "./Peers.ts";

/** Makes a bot with its own notes directory for HTTP attachment route tests. */
const makeBot = (home: string, id: string) => {
  const workingDirectory = join(home, "bots", id);
  mkdirSync(workingDirectory, { recursive: true });

  return { id, workingDirectory, projectDirectory: null } as unknown as StoredBot;
};

/** Runs `AttachmentRouteLayer` (optionally behind `OriginCheckLayer`) on a random loopback port. */
const withAttachmentServer = <A>(
  bots: ReadonlyArray<StoredBot>,
  use: (address: string) => Promise<A>,
  options: { readonly checkOrigin?: boolean; readonly tailnetUrl?: string } = {},
) =>
  Effect.runPromise(
    Effect.gen(function* () {
      const address = yield* HttpServer.addressFormattedWith((each) => Effect.succeed(each));

      return yield* Effect.promise(() => use(address));
    }).pipe(
      Effect.provide(
        HttpRouter.serve(
          options.checkOrigin
            ? Layer.merge(AttachmentRouteLayer, OriginCheckLayer)
            : AttachmentRouteLayer,
          { disableLogger: true, disableListenLog: true },
        ).pipe(
          Layer.provideMerge(BunHttpServer.layer({ hostname: "127.0.0.1", port: 0 })),
          Layer.provide(
            Layer.mergeAll(
              Layer.mock(BotRepository, {
                list: Effect.succeed(bots),
                find: (botId) => Effect.succeed(bots.find((bot) => bot.id === botId)),
              }),
              Layer.mock(Sidecar, {
                status: Effect.succeed({
                  state: "ready" as const,
                  ...(options.tailnetUrl === undefined ? {} : { url: options.tailnetUrl }),
                }),
              }),
            ),
          ),
        ),
      ),
      Effect.scoped,
    ),
  );

/** Creates a no-op executable so `BotSessions.send` never spawns the real Claude CLI in tests. */
const makeNoopClaude = (home: string) => {
  const path = join(home, "noop-claude.sh");
  writeFileSync(path, "#!/bin/sh\nexit 0\n");
  chmodSync(path, 0o755);

  return path;
};

test("POST /attachments/:botId stores raw binary bytes and GET serves them back identically", async () => {
  const home = mkdtempSync(join(tmpdir(), "clots-attach-"));
  const scout = makeBot(home, "scout");
  const payload = new Uint8Array(4096);
  for (let i = 0; i < payload.length; i += 1) {
    payload[i] = (i * 31 + 7) & 0xff;
  }

  await withAttachmentServer([scout], async (address) => {
    const upload = await fetch(
      `${address}${ATTACHMENTS_PATH}/${scout.id}?name=${encodeURIComponent("report (final).bin")}`,
      {
        method: "POST",
        headers: { "content-type": "application/octet-stream" },
        body: payload,
      },
    );

    expect(upload.status).toBe(201);
    const attachment = (await upload.json()) as Attachment;
    expect(attachment.name).toBe("report (final).bin");
    expect(attachment.mediaType).toBe("application/octet-stream");
    expect(attachment.size).toBe(payload.length);

    const fetched = await fetch(`${address}${ATTACHMENTS_PATH}/${scout.id}/${attachment.id}`);
    expect(fetched.status).toBe(200);
    const roundTripped = new Uint8Array(await fetched.arrayBuffer());
    expect(roundTripped).toEqual(payload);
  });
});

test("GET /attachments/:botId/:attachmentId serves legacy <uuid>.<ext> attachment files", async () => {
  const home = mkdtempSync(join(tmpdir(), "clots-attach-legacy-"));
  const scout = makeBot(home, "scout");
  const attachmentId = crypto.randomUUID();
  const payload = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]);
  const attachmentsDir = join(scout.workingDirectory, "attachments");
  mkdirSync(attachmentsDir, { recursive: true });
  writeFileSync(join(attachmentsDir, `${attachmentId}.png`), payload);

  await withAttachmentServer([scout], async (address) => {
    const fetched = await fetch(`${address}${ATTACHMENTS_PATH}/${scout.id}/${attachmentId}`);
    expect(fetched.status).toBe(200);
    expect(new Uint8Array(await fetched.arrayBuffer())).toEqual(payload);
  });
});

test("POST /attachments/:botId strips path traversal segments from the name", async () => {
  const home = mkdtempSync(join(tmpdir(), "clots-attach-name-"));
  const scout = makeBot(home, "scout");
  const bytes = new TextEncoder().encode("hello binary");

  await withAttachmentServer([scout], async (address) => {
    const name = encodeURIComponent("../../etc/secret note.txt");
    const upload = await fetch(`${address}${ATTACHMENTS_PATH}/${scout.id}?name=${name}`, {
      method: "POST",
      headers: { "content-type": "text/plain; charset=utf-8" },
      body: bytes,
    });

    expect(upload.status).toBe(201);
    const attachment = (await upload.json()) as Attachment;
    expect(attachment.name).toBe("secret note.txt");
    expect(attachment.mediaType).toBe("text/plain");
    expect(attachment.size).toBe(bytes.length);

    const resolved = resolveUploadedAttachment(scout.workingDirectory, attachment.id);
    expect(resolved).toBeDefined();
    expect(resolved!.path.startsWith(join(scout.workingDirectory, "attachments"))).toBe(true);
    expect(readFileSync(resolved!.path)).toEqual(Buffer.from(bytes));
  });
});

test("POST /attachments/:botId removes an upload that no message claimed for a day", async () => {
  const home = mkdtempSync(join(tmpdir(), "clots-attach-abandoned-"));
  const scout = makeBot(home, "scout");
  const metaDirectory = join(scout.workingDirectory, "attachments", ".meta");
  const options = { writeMeta: true };
  const abandoned = saveAttachment(
    scout.workingDirectory,
    new Uint8Array([1]),
    "old.bin",
    "",
    options,
  );
  const pending = saveAttachment(
    scout.workingDirectory,
    new Uint8Array([2]),
    "new.bin",
    "",
    options,
  );
  const linked = saveAttachment(scout.workingDirectory, new Uint8Array([3]), "linked.bin", "");
  const twoDaysAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
  utimesSync(join(metaDirectory, `${abandoned.attachment.id}.json`), twoDaysAgo, twoDaysAgo);

  await withAttachmentServer([scout], async (address) => {
    const upload = await fetch(`${address}${ATTACHMENTS_PATH}/${scout.id}?name=next.bin`, {
      method: "POST",
      body: new Uint8Array([4]),
    });
    expect(upload.status).toBe(201);
  });

  expect(existsSync(abandoned.path)).toBe(false);
  expect(existsSync(join(metaDirectory, `${abandoned.attachment.id}.json`))).toBe(false);
  expect(existsSync(pending.path)).toBe(true);
  expect(existsSync(join(metaDirectory, `${pending.attachment.id}.json`))).toBe(true);
  expect(existsSync(linked.path)).toBe(true);
});

test("POST /attachments/:botId returns 404 for an unknown bot", async () => {
  const home = mkdtempSync(join(tmpdir(), "clots-attach-404-"));
  const scout = makeBot(home, "scout");

  await withAttachmentServer([scout], async (address) => {
    const response = await fetch(`${address}${ATTACHMENTS_PATH}/missing-bot?name=a.txt`, {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: new TextEncoder().encode("hi"),
    });

    expect(response.status).toBe(404);
  });
});

test("POST /attachments/:botId rejects declared Content-Length larger than MAX_UPLOAD_BYTES with 413", async () => {
  const home = mkdtempSync(join(tmpdir(), "clots-attach-413-cl-"));
  const scout = makeBot(home, "scout");

  await withAttachmentServer([scout], async (address) => {
    const oversized = new Uint8Array(MAX_UPLOAD_BYTES + 1);
    const declaredResponse = await fetch(`${address}${ATTACHMENTS_PATH}/${scout.id}?name=big.bin`, {
      method: "POST",
      headers: { "content-type": "application/octet-stream" },
      body: oversized,
    });
    expect(declaredResponse.status).toBe(413);
  });
});

test("POST /attachments/:botId rejects streamed bodies larger than MAX_UPLOAD_BYTES with 413", async () => {
  const home = mkdtempSync(join(tmpdir(), "clots-attach-413-stream-"));
  const scout = makeBot(home, "scout");

  await withAttachmentServer([scout], async (address) => {
    // Chunked stream without Content-Length is aborted as soon as streamed bytes cross the cap.
    const chunk = new Uint8Array(1024 * 1024);
    let sent = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent >= MAX_UPLOAD_BYTES + 1024 * 1024) {
          controller.close();

          return;
        }

        sent += chunk.byteLength;
        controller.enqueue(chunk);
      },
    });
    const streamedResponse = await fetch(
      `${address}${ATTACHMENTS_PATH}/${scout.id}?name=stream.bin`,
      {
        method: "POST",
        headers: { "content-type": "application/octet-stream" },
        body: stream,
      },
    );
    expect(streamedResponse.status).toBe(413);
  });
});

test("POST and OPTIONS /attachments/:botId enforce OriginCheck and return CORS headers for allowed origins", async () => {
  const home = mkdtempSync(join(tmpdir(), "clots-attach-origin-"));
  const scout = makeBot(home, "scout");
  const tailnetUrl = "https://clots-titus.tail1234.ts.net";

  await withAttachmentServer(
    [scout],
    async (address) => {
      const preflight = await fetch(`${address}${ATTACHMENTS_PATH}/${scout.id}?name=a.png`, {
        method: "OPTIONS",
        headers: {
          host: "clots-titus.tail1234.ts.net",
          origin: "https://clots-mbp.tail1234.ts.net",
        },
      });
      expect(preflight.status).toBe(204);
      expect(preflight.headers.get("access-control-allow-origin")).toBe(
        "https://clots-mbp.tail1234.ts.net",
      );

      const allowedUpload = await fetch(`${address}${ATTACHMENTS_PATH}/${scout.id}?name=a.png`, {
        method: "POST",
        headers: {
          host: "clots-titus.tail1234.ts.net",
          origin: "https://clots-mbp.tail1234.ts.net",
          "content-type": "image/png",
        },
        body: new Uint8Array([1, 2, 3]),
      });
      expect(allowedUpload.status).toBe(201);
      expect(allowedUpload.headers.get("access-control-allow-origin")).toBe(
        "https://clots-mbp.tail1234.ts.net",
      );

      const evilUpload = await fetch(`${address}${ATTACHMENTS_PATH}/${scout.id}?name=a.png`, {
        method: "POST",
        headers: {
          host: "clots-titus.tail1234.ts.net",
          origin: "https://evil.example",
          "content-type": "image/png",
        },
        body: new Uint8Array([1, 2, 3]),
      });
      expect(evilUpload.status).toBe(403);
      expect(evilUpload.headers.get("access-control-allow-origin")).toBeNull();
    },
    { checkOrigin: true, tailnetUrl },
  );
});

test("resolveUploadedAttachment blocks path traversal, tampered metadata, and cross-bot ids", () => {
  const home = mkdtempSync(join(tmpdir(), "clots-attach-sec-"));
  const scout = makeBot(home, "scout");
  const atlas = makeBot(home, "atlas");

  const scoutFile = saveAttachment(
    scout.workingDirectory,
    new TextEncoder().encode("scout"),
    "scout.txt",
    "text/plain",
    { writeMeta: true },
  );
  const atlasFile = saveAttachment(
    atlas.workingDirectory,
    new TextEncoder().encode("atlas"),
    "atlas.txt",
    "text/plain",
    { writeMeta: true },
  );

  // Tamper a metadata file so its `fileName` attempts to escape `attachments/`.
  const tamperedId = crypto.randomUUID();
  writeFileSync(join(home, "outside.txt"), "secret");
  writeFileSync(
    join(scout.workingDirectory, "attachments", ".meta", `${tamperedId}.json`),
    JSON.stringify({
      id: tamperedId,
      name: "outside.txt",
      mediaType: "text/plain",
      size: 6,
      fileName: "../../../outside.txt",
    }),
  );

  expect(resolveUploadedAttachment(scout.workingDirectory, "../outside.txt")).toBeUndefined();
  expect(resolveUploadedAttachment(scout.workingDirectory, "not-a-uuid")).toBeUndefined();
  expect(
    resolveUploadedAttachment(scout.workingDirectory, atlasFile.attachment.id),
  ).toBeUndefined();
  expect(resolveUploadedAttachment(scout.workingDirectory, tamperedId)).toBeUndefined();

  const valid = claimUploadedAttachments(scout.workingDirectory, [
    scoutFile.attachment.id,
    scoutFile.attachment.id,
    atlasFile.attachment.id,
    tamperedId,
    crypto.randomUUID(),
  ]);
  expect(valid.map((item) => item.attachment)).toEqual([scoutFile.attachment]);
});

test("SendMessage links pre-uploaded attachmentIds without rewriting bytes and WatchServer advertises binaryUploads", async () => {
  const home = mkdtempSync(join(tmpdir(), "clots-send-attach-"));
  const config = Layer.succeed(ClotsConfig, {
    home,
    port: 0,
    claudePath: makeNoopClaude(home),
    webRoot: undefined,
    webDevPort: undefined,
    tailnet: false,
  });
  const services = BotSessions.layer.pipe(
    Layer.provideMerge(
      Layer.mergeAll(
        BotRepository.layer,
        ProjectRepository.layer,
        ScheduleRepository.layer,
        PushDevices.layer,
        Layer.mock(Sidecar, { status: Effect.succeed({ state: "off" as const }) }),
        Layer.mock(Peers, { ownName: "test", bots: () => [], links: () => [] }),
      ),
    ),
    Layer.provide(MigrationsLayer),
    Layer.provide(SqliteClient.layer({ filename: ":memory:" })),
    Layer.provideMerge(config),
  );

  const result = await Effect.runPromise(
    Effect.gen(function* () {
      const bots = yield* BotRepository;
      const rpc = yield* RpcTest.makeClient(ClotsRpcs);
      const scout = yield* bots.create({
        name: "Scout",
        instructions: "",
        color: "blue",
        shape: "drop",
      });
      const atlas = yield* bots.create({
        name: "Atlas",
        instructions: "",
        color: "green",
        shape: "bean",
      });

      const serverInfo = yield* Stream.runHead(rpc.WatchServer());
      const scoutSaved = saveAttachment(
        scout.workingDirectory,
        new Uint8Array([10, 20, 30, 40]),
        "photo.bin",
        "application/octet-stream",
        { writeMeta: true },
      );
      const atlasSaved = saveAttachment(
        atlas.workingDirectory,
        new Uint8Array([99, 98]),
        "foreign.bin",
        "application/octet-stream",
        { writeMeta: true },
      );
      const beforeInode = statSync(scoutSaved.path).ino;

      const messageId = crypto.randomUUID();
      yield* rpc.SendMessage({
        botId: scout.id,
        messageId,
        text: "See attached",
        attachments: [],
        attachmentIds: [scoutSaved.attachment.id, atlasSaved.attachment.id, crypto.randomUUID()],
      });

      // Retrying the same messageId must keep the pre-uploaded file intact on disk.
      yield* rpc.SendMessage({
        botId: scout.id,
        messageId,
        text: "See attached",
        attachments: [],
        attachmentIds: [scoutSaved.attachment.id],
      });

      // The Composer uploads the files again when it sends a failed message again with the same id.
      const uploadedAgain = saveAttachment(
        scout.workingDirectory,
        new Uint8Array([10, 20, 30, 40]),
        "photo.bin",
        "application/octet-stream",
        { writeMeta: true },
      );
      yield* rpc.SendMessage({
        botId: scout.id,
        messageId,
        text: "See attached",
        attachments: [],
        attachmentIds: [uploadedAgain.attachment.id],
      });

      const messages = yield* bots.messagesAfter(scout.id, 0);

      return {
        binaryUploads: serverInfo._tag === "Some" ? serverInfo.value.binaryUploads : undefined,
        messages,
        stillExists: existsSync(scoutSaved.path),
        resendCopyExists: existsSync(uploadedAgain.path),
        leftMeta: readdirSync(join(scout.workingDirectory, "attachments", ".meta")),
        sameInode: statSync(scoutSaved.path).ino === beforeInode,
        expectedAttachment: scoutSaved.attachment,
      };
    }).pipe(Effect.scoped, Effect.provide(HandlersLayer.pipe(Layer.provideMerge(services)))),
  );

  expect(result.binaryUploads).toBe(true);
  expect(result.messages).toHaveLength(1);
  expect(result.messages[0]!.attachments).toEqual([result.expectedAttachment]);
  expect(result.stillExists).toBe(true);
  expect(result.resendCopyExists).toBe(false);
  expect(result.leftMeta).toEqual([]);
  expect(result.sameInode).toBe(true);
});
