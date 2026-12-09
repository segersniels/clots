import { ATTACHMENTS_PATH, RPC_PATH } from "@clots/contracts";
import { BunHttpServer } from "@effect/platform-bun";
import { expect, test } from "bun:test";
import { Effect, Layer, Schema } from "effect";
import { HttpRouter, HttpServer } from "effect/http";
import { Rpc, RpcGroup, RpcSerialization, RpcServer } from "effect/rpc";
import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from "node:fs";
import { request as httpRequest, type IncomingHttpHeaders } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { brotliDecompressSync, gunzipSync, zstdDecompressSync } from "node:zlib";

import { AttachmentRouteLayer } from "./bots/AttachmentRoute.ts";
import { BotRepository, type StoredBot } from "./bots/BotRepository.ts";
import { CompressionLayer, makeWebLayer } from "./server.ts";

/** Raw HTTP response captured directly from the wire without automatic decompression. */
interface RawResponse {
  readonly status: number;
  readonly headers: IncomingHttpHeaders;
  readonly body: Buffer;
}

/** Sends a plain HTTP GET request so tests can verify exact wire headers and compressed bytes. */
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

/** Minimal RPC group for verifying WebSocket upgrades alongside HTTP compression middleware. */
const PingRpcs = RpcGroup.make(
  Rpc.make("Ping", {
    payload: { value: Schema.String },
    success: Schema.String,
  }),
);

/** Builds a temporary built web root mirroring Vite's dist layout. */
const makeWebRoot = () => {
  const root = mkdtempSync(join(tmpdir(), "clots-web-"));
  mkdirSync(join(root, "assets"), { recursive: true });

  const html = `<!doctype html><html><body>${"<div class='app'>clots</div>".repeat(80)}</body></html>`;
  const js = `export const boot = () => "${"bundle-chunk-code-".repeat(120)}";\n`;
  const css = `.app { color: var(--fg); }\n`.repeat(100);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg">${"<circle r='5'/>".repeat(120)}</svg>`;
  const manifest = JSON.stringify({ name: "clots", short_name: "clots" });
  const pngBytes = Buffer.alloc(4096, 0x89);
  const jpgBytes = Buffer.alloc(4096, 0xff);
  const woff2Bytes = Buffer.alloc(4096, 0x77);

  writeFileSync(join(root, "index.html"), html);
  writeFileSync(join(root, "icon.svg"), svg);
  writeFileSync(join(root, "manifest.webmanifest"), manifest);
  writeFileSync(join(root, "assets", "index-a1b2c3d4.js"), js);
  writeFileSync(join(root, "assets", "index-a1b2c3d4.css"), css);
  writeFileSync(join(root, "assets", "logo-a1b2c3d4.png"), pngBytes);
  writeFileSync(join(root, "assets", "hero-a1b2c3d4.jpg"), jpgBytes);
  writeFileSync(join(root, "assets", "inter-a1b2c3d4.woff2"), woff2Bytes);

  return { root, html, js, css, svg, manifest, pngBytes, jpgBytes, woff2Bytes };
};

test("static assets split immutable Cache-Control on /assets/* from no-cache on root files and compress eligible assets", async () => {
  const web = makeWebRoot();

  await Effect.runPromise(
    Effect.gen(function* () {
      const address = yield* HttpServer.addressFormattedWith((each) => Effect.succeed(each));

      yield* Effect.promise(async () => {
        // Content-hashed JS compresses with br and gets immutable Cache-Control.
        const jsBr = await rawGet(`${address}/assets/index-a1b2c3d4.js`, {
          "accept-encoding": "br",
        });
        expect(jsBr.status).toBe(200);
        expect(jsBr.headers["cache-control"]).toBe("public, max-age=31536000, immutable");
        expect(jsBr.headers["content-encoding"]).toBe("br");
        expect(jsBr.headers.vary).toBe("Accept-Encoding");
        expect(jsBr.body.byteLength).toBeLessThan(Buffer.byteLength(web.js));
        expect(brotliDecompressSync(jsBr.body).toString("utf8")).toBe(web.js);

        // Content-hashed CSS compresses with gzip and gets immutable Cache-Control.
        const cssGz = await rawGet(`${address}/assets/index-a1b2c3d4.css`, {
          "accept-encoding": "gzip",
        });
        expect(cssGz.status).toBe(200);
        expect(cssGz.headers["cache-control"]).toBe("public, max-age=31536000, immutable");
        expect(cssGz.headers["content-encoding"]).toBe("gzip");
        expect(cssGz.headers.vary).toBe("Accept-Encoding");
        expect(gunzipSync(cssGz.body).toString("utf8")).toBe(web.css);

        // Already-compressed PNG, JPEG, and WOFF2 under /assets/ get immutable caching without recompression.
        for (const [name, expected] of [
          ["logo-a1b2c3d4.png", web.pngBytes],
          ["hero-a1b2c3d4.jpg", web.jpgBytes],
          ["inter-a1b2c3d4.woff2", web.woff2Bytes],
        ] as const) {
          const res = await rawGet(`${address}/assets/${name}`, {
            "accept-encoding": "zstd, br, gzip",
          });
          expect(res.status).toBe(200);
          expect(res.headers["cache-control"]).toBe("public, max-age=31536000, immutable");
          expect(res.headers["content-encoding"]).toBeUndefined();
          expect(res.body).toEqual(expected);
        }

        // Missing file under /assets/ returns 404 instead of SPA index.html.
        const missingAsset = await rawGet(`${address}/assets/missing-deadbeef.js`, {
          accept: "text/html",
        });
        expect(missingAsset.status).toBe(404);

        // Root HTML, index.html, SPA fallback, icon.svg, and manifest stay no-cache.
        const rootHtml = await rawGet(`${address}/`, { "accept-encoding": "gzip" });
        expect(rootHtml.status).toBe(200);
        expect(rootHtml.headers["cache-control"]).toBe("no-cache");
        expect(rootHtml.headers["content-encoding"]).toBe("gzip");
        expect(rootHtml.headers.vary).toBe("Accept-Encoding");
        expect(gunzipSync(rootHtml.body).toString("utf8")).toBe(web.html);

        const indexHtml = await rawGet(`${address}/index.html`, { "accept-encoding": "br" });
        expect(indexHtml.status).toBe(200);
        expect(indexHtml.headers["cache-control"]).toBe("no-cache");
        expect(indexHtml.headers["content-encoding"]).toBe("br");
        expect(brotliDecompressSync(indexHtml.body).toString("utf8")).toBe(web.html);

        // Conditional revalidation against a static file's ETag returns 304 Not Modified.
        const indexNotModified = await rawGet(`${address}/index.html`, {
          "accept-encoding": "br",
          "if-none-match": indexHtml.headers.etag!,
        });
        expect(indexNotModified.status).toBe(304);
        expect(indexNotModified.body.byteLength).toBe(0);
        expect(indexNotModified.headers["cache-control"]).toBe("no-cache");

        const spaFallback = await rawGet(`${address}/bots/scout`, {
          accept: "text/html",
          "accept-encoding": "zstd, br, gzip",
        });
        expect(spaFallback.status).toBe(200);
        expect(spaFallback.headers["cache-control"]).toBe("no-cache");
        expect(spaFallback.headers["content-encoding"]).toBe("zstd");
        expect(zstdDecompressSync(spaFallback.body).toString("utf8")).toBe(web.html);

        const iconSvg = await rawGet(`${address}/icon.svg`, { "accept-encoding": "br" });
        expect(iconSvg.status).toBe(200);
        expect(iconSvg.headers["cache-control"]).toBe("no-cache");
        expect(iconSvg.headers["content-encoding"]).toBe("br");
        expect(brotliDecompressSync(iconSvg.body).toString("utf8")).toBe(web.svg);

        const manifestRes = await rawGet(`${address}/manifest.webmanifest`, {
          "accept-encoding": "br",
        });
        expect(manifestRes.status).toBe(200);
        expect(manifestRes.headers["cache-control"]).toBe("no-cache");
      });
    }).pipe(
      Effect.provide(
        HttpRouter.serve(Layer.mergeAll(makeWebLayer(web.root), CompressionLayer), {
          disableLogger: true,
          disableListenLog: true,
        }).pipe(Layer.provideMerge(BunHttpServer.layer({ hostname: "127.0.0.1", port: 0 }))),
      ),
      Effect.scoped,
    ),
  );
});

test("attachments compress eligible types, skip PNG, and honor If-None-Match / If-Modified-Since with 304", async () => {
  const home = mkdtempSync(join(tmpdir(), "clots-attachments-"));
  const workingDirectory = join(home, "bots", "scout");
  const attachmentsDir = join(workingDirectory, "attachments");
  mkdirSync(attachmentsDir, { recursive: true });

  const jsonId = "11111111-1111-4111-8111-111111111111";
  const pngId = "22222222-2222-4222-8222-222222222222";
  const jsonPayload = JSON.stringify({
    rows: Array.from({ length: 100 }, (_, i) => ({ id: i, text: "attachment payload" })),
  });
  const pngBytes = Buffer.alloc(4096, 0x89);
  const jsonPath = join(attachmentsDir, `${jsonId}-report.json`);
  const pngPath = join(attachmentsDir, `${pngId}-shot.png`);
  writeFileSync(jsonPath, jsonPayload);
  writeFileSync(pngPath, pngBytes);
  const stamp = new Date("2026-02-01T10:00:00.000Z");
  utimesSync(jsonPath, stamp, stamp);

  const bot = { id: "scout", workingDirectory, projectDirectory: null } as unknown as StoredBot;

  await Effect.runPromise(
    Effect.gen(function* () {
      const address = yield* HttpServer.addressFormattedWith((each) => Effect.succeed(each));

      yield* Effect.promise(async () => {
        const jsonUrl = `${address}${ATTACHMENTS_PATH}/${bot.id}/${jsonId}`;
        const pngUrl = `${address}${ATTACHMENTS_PATH}/${bot.id}/${pngId}`;

        // Compressible JSON attachment compresses with br and carries immutable private Cache-Control.
        const first = await rawGet(jsonUrl, { "accept-encoding": "br" });
        expect(first.status).toBe(200);
        expect(first.headers["content-type"]).toContain("application/json");
        expect(first.headers["cache-control"]).toBe("private, max-age=31536000, immutable");
        expect(first.headers["content-encoding"]).toBe("br");
        expect(first.headers.vary).toBe("Accept-Encoding");
        expect(brotliDecompressSync(first.body).toString("utf8")).toBe(jsonPayload);

        const etag = first.headers.etag;
        const lastModified = first.headers["last-modified"];
        expect(etag).toBeDefined();
        expect(lastModified).toBeDefined();

        // Matching If-None-Match returns 304 Not Modified with empty body.
        const notModified = await rawGet(jsonUrl, {
          "accept-encoding": "br",
          "if-none-match": etag!,
        });
        expect(notModified.status).toBe(304);
        expect(notModified.body.byteLength).toBe(0);
        expect(notModified.headers.etag).toBe(etag!.replace(/^W\//, ""));
        expect(notModified.headers["last-modified"]).toBe(lastModified);
        expect(notModified.headers["cache-control"]).toBe("private, max-age=31536000, immutable");

        // Matching If-Modified-Since also returns 304 Not Modified.
        const notModifiedDate = await rawGet(jsonUrl, {
          "if-modified-since": lastModified!,
        });
        expect(notModifiedDate.status).toBe(304);
        expect(notModifiedDate.body.byteLength).toBe(0);

        // Changing the file invalidates ETag and returns 200.
        const updatedJson = JSON.stringify({ updated: true, pad: "x".repeat(1500) });
        writeFileSync(jsonPath, updatedJson);
        const laterStamp = new Date("2026-02-01T10:05:00.000Z");
        utimesSync(jsonPath, laterStamp, laterStamp);

        const updated = await rawGet(jsonUrl, {
          "accept-encoding": "gzip",
          "if-none-match": etag!,
        });
        expect(updated.status).toBe(200);
        expect(updated.headers["content-encoding"]).toBe("gzip");
        expect(gunzipSync(updated.body).toString("utf8")).toBe(updatedJson);

        // Already-compressed PNG attachment stays uncompressed.
        const pngRes = await rawGet(pngUrl, { "accept-encoding": "zstd, br, gzip" });
        expect(pngRes.status).toBe(200);
        expect(pngRes.headers["content-type"]).toBe("image/png");
        expect(pngRes.headers["content-encoding"]).toBeUndefined();
        expect(pngRes.body).toEqual(pngBytes);
      });
    }).pipe(
      Effect.provide(
        HttpRouter.serve(Layer.mergeAll(AttachmentRouteLayer, CompressionLayer), {
          disableLogger: true,
          disableListenLog: true,
        }).pipe(
          Layer.provideMerge(BunHttpServer.layer({ hostname: "127.0.0.1", port: 0 })),
          Layer.provide(
            Layer.mock(BotRepository, {
              list: Effect.succeed([bot]),
              find: (botId) => Effect.succeed(botId === bot.id ? bot : undefined),
            }),
          ),
        ),
      ),
      Effect.scoped,
    ),
  );
});

test("WebSocket upgrades on /rpc keep working with CompressionLayer enabled", async () => {
  const PingHandlersLayer = PingRpcs.toLayer({
    Ping: ({ value }) => Effect.succeed(`pong:${value}`),
  });
  const RpcTestLayer = RpcServer.layer(PingRpcs).pipe(
    Layer.provide(PingHandlersLayer),
    Layer.provide(RpcServer.layerProtocolWebsocket({ path: RPC_PATH })),
    Layer.provide(RpcSerialization.layerJson),
  );

  await Effect.runPromise(
    Effect.gen(function* () {
      const address = yield* HttpServer.addressFormattedWith((each) => Effect.succeed(each));
      const wsUrl = `${address.replace(/^http/, "ws")}${RPC_PATH}`;

      const reply = yield* Effect.promise(
        () =>
          new Promise<string>((resolve, reject) => {
            const ws = new WebSocket(wsUrl);
            ws.addEventListener("open", () => {
              ws.send(
                JSON.stringify({
                  _tag: "Request",
                  id: "1",
                  tag: "Ping",
                  payload: { value: "hello" },
                  headers: [],
                }),
              );
            });
            ws.addEventListener("message", (event) => {
              const text = String(event.data);
              if (text.includes("pong:hello")) {
                ws.close();
                resolve(text);
              }
            });
            ws.addEventListener("error", () => reject(new Error("WebSocket error")));
          }),
      );

      expect(reply).toContain("pong:hello");
    }).pipe(
      Effect.provide(
        HttpRouter.serve(Layer.mergeAll(RpcTestLayer, CompressionLayer), {
          disableLogger: true,
          disableListenLog: true,
        }).pipe(Layer.provideMerge(BunHttpServer.layer({ hostname: "127.0.0.1", port: 0 }))),
      ),
      Effect.scoped,
    ),
  );
});
