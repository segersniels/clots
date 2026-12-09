import { BOT_FILES_PATH } from "@clots/contracts";
import { BunHttpServer } from "@effect/platform-bun";
import { expect, test } from "bun:test";
import { Effect, Layer } from "effect";
import { HttpRouter, HttpServer } from "effect/http";
import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from "node:fs";
import { request as httpRequest, type IncomingHttpHeaders } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { brotliDecompressSync, gunzipSync, zstdDecompressSync } from "node:zlib";

import { CompressionLayer } from "../server.ts";
import { BotFileRouteLayer } from "./BotFileRoute.ts";
import { BotRepository, type StoredBot } from "./BotRepository.ts";

/** Raw HTTP response captured directly from the wire without automatic decompression. */
interface RawResponse {
  readonly status: number;
  readonly headers: IncomingHttpHeaders;
  readonly body: Buffer;
}

/** Sends a plain HTTP GET request so tests can inspect exact wire headers and compressed bytes. */
const rawGet = (url: string, headers: Record<string, string> = {}): Promise<RawResponse> =>
  new Promise((resolve, reject) => {
    const req = httpRequest(url, { method: "GET", headers }, (res) => {
      const chunks: Array<Buffer> = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("end", () =>
        resolve({
          status: res.statusCode ?? 0,
          headers: res.headers,
          body: Buffer.concat(chunks),
        }),
      );
    });
    req.on("error", reject);
    req.end();
  });

/** Makes a bot with its own notes directory, which holds a screenshot and a browser profile with cookies. */
const makeBot = (home: string, id: string) => {
  const workingDirectory = join(home, "bots", id);
  mkdirSync(join(workingDirectory, ".browser-profile", "Default"), { recursive: true });
  writeFileSync(join(workingDirectory, "shot.png"), "png");
  writeFileSync(join(workingDirectory, ".browser-profile", "Default", "Cookies"), "secret");

  return { id, workingDirectory, projectDirectory: null } as unknown as StoredBot;
};

/** Runs `BotFileRouteLayer` (with HTTP compression) on an ephemeral port for the duration of `run`. */
const withFileServer = <A>(bots: ReadonlyArray<StoredBot>, run: (address: string) => Promise<A>) =>
  Effect.runPromise(
    Effect.gen(function* () {
      const address = yield* HttpServer.addressFormattedWith((each) => Effect.succeed(each));

      return yield* Effect.promise(() => run(address));
    }).pipe(
      Effect.provide(
        HttpRouter.serve(Layer.mergeAll(BotFileRouteLayer, CompressionLayer), {
          disableLogger: true,
          disableListenLog: true,
        }).pipe(
          Layer.provideMerge(BunHttpServer.layer({ hostname: "127.0.0.1", port: 0 })),
          Layer.provide(
            Layer.mock(BotRepository, {
              list: Effect.succeed(bots),
              find: (botId) => Effect.succeed(bots.find((bot) => bot.id === botId)),
            }),
          ),
        ),
      ),
      Effect.scoped,
    ),
  );

/** Runs the route for the given bots, and gives the status of a request for each path through the first bot. */
const statuses = (bots: ReadonlyArray<StoredBot>, paths: ReadonlyArray<string>) =>
  withFileServer(bots, (address) =>
    Promise.all(
      paths.map(async (path) => {
        const query = new URLSearchParams({ path });
        const response = await fetch(`${address}${BOT_FILES_PATH}/${bots[0]!.id}?${query}`);

        return response.status;
      }),
    ),
  );

/** Builds the `/files/:botId?path=...` URL for a bot and absolute file path. */
const fileUrl = (address: string, botId: string, path: string) =>
  `${address}${BOT_FILES_PATH}/${botId}?${new URLSearchParams({ path })}`;

test("a bot shows its own files and the files in the notes directory of another bot", async () => {
  const home = mkdtempSync(join(tmpdir(), "clots-files-"));
  const scout = makeBot(home, "scout");
  const atlas = makeBot(home, "atlas");

  const result = await statuses(
    [scout, atlas],
    [join(scout.workingDirectory, "shot.png"), join(atlas.workingDirectory, "shot.png")],
  );

  expect(result).toEqual([200, 200]);
});

test("no file in a browser profile passes, of the bot itself or of another bot", async () => {
  const home = mkdtempSync(join(tmpdir(), "clots-files-"));
  const scout = makeBot(home, "scout");
  const atlas = makeBot(home, "atlas");

  const result = await statuses(
    [scout, atlas],
    [
      join(scout.workingDirectory, ".browser-profile", "Default", "Cookies"),
      join(atlas.workingDirectory, ".browser-profile", "Default", "Cookies"),
    ],
  );

  expect(result).toEqual([404, 404]);
});

test("a file outside the notes directories stays refused, also by a path with `..`", async () => {
  const home = mkdtempSync(join(tmpdir(), "clots-files-"));
  const scout = makeBot(home, "scout");
  writeFileSync(join(home, "outside.png"), "png");

  const result = await statuses(
    [scout],
    [join(home, "outside.png"), join(scout.workingDirectory, "..", "..", "outside.png")],
  );

  expect(result).toEqual([404, 404]);
});

test("compressible bot files get Content-Type and compress with br, gzip, and zstd while PNG stays uncompressed", async () => {
  const home = mkdtempSync(join(tmpdir(), "clots-files-"));
  const scout = makeBot(home, "scout");
  const jsonText = JSON.stringify({ entries: Array.from({ length: 120 }, (_, i) => `item-${i}`) });
  const mdText = `# Heading\n\n${"Repeated markdown paragraph content for compression.\n".repeat(60)}`;
  const svgText = `<svg xmlns="http://www.w3.org/2000/svg">${"<rect width='10' height='10'/>".repeat(100)}</svg>`;
  const pngBytes = Buffer.alloc(4096, 0x89);

  const jsonPath = join(scout.workingDirectory, "report.json");
  const mdPath = join(scout.workingDirectory, "notes.md");
  const svgPath = join(scout.workingDirectory, "diagram.svg");
  const pngPath = join(scout.workingDirectory, "large.png");
  writeFileSync(jsonPath, jsonText);
  writeFileSync(mdPath, mdText);
  writeFileSync(svgPath, svgText);
  writeFileSync(pngPath, pngBytes);

  await withFileServer([scout], async (address) => {
    const brJson = await rawGet(fileUrl(address, scout.id, jsonPath), { "accept-encoding": "br" });
    expect(brJson.status).toBe(200);
    expect(brJson.headers["content-type"]).toContain("application/json");
    expect(brJson.headers["content-encoding"]).toBe("br");
    expect(brJson.headers.vary).toBe("Accept-Encoding");
    expect(brJson.body.byteLength).toBeLessThan(Buffer.byteLength(jsonText));
    expect(brotliDecompressSync(brJson.body).toString("utf8")).toBe(jsonText);

    const gzMd = await rawGet(fileUrl(address, scout.id, mdPath), { "accept-encoding": "gzip" });
    expect(gzMd.status).toBe(200);
    expect(gzMd.headers["content-type"]).toContain("text/markdown");
    expect(gzMd.headers["content-encoding"]).toBe("gzip");
    expect(gzMd.headers.vary).toBe("Accept-Encoding");
    expect(gzMd.body.byteLength).toBeLessThan(Buffer.byteLength(mdText));
    expect(gunzipSync(gzMd.body).toString("utf8")).toBe(mdText);

    const zstdSvg = await rawGet(fileUrl(address, scout.id, svgPath), {
      "accept-encoding": "zstd, br, gzip",
    });
    expect(zstdSvg.status).toBe(200);
    expect(zstdSvg.headers["content-type"]).toContain("image/svg+xml");
    expect(zstdSvg.headers["content-encoding"]).toBe("zstd");
    expect(zstdSvg.headers.vary).toBe("Accept-Encoding");
    expect(zstdDecompressSync(zstdSvg.body).toString("utf8")).toBe(svgText);

    const pngRes = await rawGet(fileUrl(address, scout.id, pngPath), {
      "accept-encoding": "zstd, br, gzip",
    });
    expect(pngRes.status).toBe(200);
    expect(pngRes.headers["content-type"]).toBe("image/png");
    expect(pngRes.headers["content-encoding"]).toBeUndefined();
    expect(pngRes.body).toEqual(pngBytes);
  });
});

test("bot files return 304 Not Modified on matching If-None-Match and If-Modified-Since, and 200 after modification", async () => {
  const home = mkdtempSync(join(tmpdir(), "clots-files-"));
  const scout = makeBot(home, "scout");
  const filePath = join(scout.workingDirectory, "notes.txt");
  const initialBody = "initial note content ".repeat(100);
  writeFileSync(filePath, initialBody);
  const initialTime = new Date("2026-01-15T12:00:00.000Z");
  utimesSync(filePath, initialTime, initialTime);

  await withFileServer([scout], async (address) => {
    const url = fileUrl(address, scout.id, filePath);
    const first = await rawGet(url, { "accept-encoding": "gzip" });
    expect(first.status).toBe(200);
    expect(first.headers["cache-control"]).toBe("private, no-cache");
    const etag = first.headers.etag;
    const lastModified = first.headers["last-modified"];
    expect(etag).toBeDefined();
    expect(lastModified).toBeDefined();

    /** Matching ETag returns 304 with empty body; 304 skips compression so its ETag is unweakened. */
    const notModifiedByEtag = await rawGet(url, {
      "accept-encoding": "gzip",
      "if-none-match": etag!,
    });
    expect(notModifiedByEtag.status).toBe(304);
    expect(notModifiedByEtag.body.byteLength).toBe(0);
    expect(notModifiedByEtag.headers.etag).toBe(etag!.replace(/^W\//, ""));
    expect(notModifiedByEtag.headers["last-modified"]).toBe(lastModified);
    expect(notModifiedByEtag.headers["cache-control"]).toBe("private, no-cache");
    expect(notModifiedByEtag.headers["content-encoding"]).toBeUndefined();

    // Matching If-Modified-Since returns 304 when If-None-Match is absent.
    const notModifiedByDate = await rawGet(url, {
      "if-modified-since": lastModified!,
    });
    expect(notModifiedByDate.status).toBe(304);
    expect(notModifiedByDate.body.byteLength).toBe(0);

    // Per RFC 9110 §13.1.3, non-matching If-None-Match overrides a matching If-Modified-Since.
    const etagTakesPrecedence = await rawGet(url, {
      "if-none-match": '"stale-tag"',
      "if-modified-since": lastModified!,
    });
    expect(etagTakesPrecedence.status).toBe(200);

    // Modifying the file invalidates both ETag and Last-Modified and returns 200 with updated bytes.
    const updatedBody = "updated note content with more details ".repeat(100);
    writeFileSync(filePath, updatedBody);
    const updatedTime = new Date("2026-01-15T12:05:00.000Z");
    utimesSync(filePath, updatedTime, updatedTime);

    const refreshed = await rawGet(url, {
      "accept-encoding": "gzip",
      "if-none-match": etag!,
    });
    expect(refreshed.status).toBe(200);
    expect(refreshed.headers.etag).not.toBe(etag);
    expect(gunzipSync(refreshed.body).toString("utf8")).toBe(updatedBody);
  });
});

test("206 Partial Content byte ranges stay uncompressed and ignore If-None-Match", async () => {
  const home = mkdtempSync(join(tmpdir(), "clots-files-"));
  const scout = makeBot(home, "scout");
  const filePath = join(scout.workingDirectory, "transcript.txt");
  const content = "0123456789abcdef".repeat(200);
  writeFileSync(filePath, content);

  await withFileServer([scout], async (address) => {
    const url = fileUrl(address, scout.id, filePath);
    const full = await rawGet(url);
    const etag = full.headers.etag!;

    const partial = await rawGet(url, {
      "accept-encoding": "zstd, br, gzip",
      range: "bytes=16-63",
      "if-none-match": etag,
    });
    expect(partial.status).toBe(206);
    expect(partial.headers["content-encoding"]).toBeUndefined();
    expect(partial.headers["content-type"]).toContain("text/plain");
    expect(partial.headers["content-range"]).toBe(`bytes 16-63/${Buffer.byteLength(content)}`);
    expect(partial.body.toString("utf8")).toBe(content.slice(16, 64));
  });
});
