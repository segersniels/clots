import { ATTACHMENTS_PATH, MAX_UPLOAD_BYTES, type BotId } from "@clots/contracts";
import { Effect, Layer, Stream } from "effect";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";

import { findAttachmentFile, saveAttachment } from "./Attachments.ts";
import { BotRepository } from "./BotRepository.ts";

const notFound = HttpServerResponse.empty({ status: 404 });

/** Sentinel error raised while streaming a request body as soon as it exceeds `MAX_UPLOAD_BYTES`. */
const PAYLOAD_TOO_LARGE = "PayloadTooLarge" as const;

/**
 * Builds CORS headers for a verified `Origin`. `OriginCheckLayer` rejects disallowed origins with
 * 403 before this route runs, so echoing the allowed origin lets multi-server web clients upload
 * across tailnet hosts.
 */
const corsHeaders = (
  request: HttpServerRequest.HttpServerRequest,
  preflight = false,
): Record<string, string> => {
  const origin = request.headers.origin;
  if (origin === undefined) {
    return {};
  }

  return preflight
    ? {
        "access-control-allow-origin": origin,
        "access-control-allow-methods": "POST, OPTIONS",
        "access-control-allow-headers": "content-type, x-filename",
        "access-control-max-age": "86400",
        vary: "Origin",
      }
    : {
        "access-control-allow-origin": origin,
        vary: "Origin",
      };
};

/** Decodes a URI-encoded header value without throwing on malformed percent-escapes. */
const safeDecodeHeader = (value: string) => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

/** Extracts the uploaded filename from the `?name=` query parameter or the `X-Filename` header. */
const extractFilename = (request: HttpServerRequest.HttpServerRequest) => {
  const fromQuery = new URL(request.url, "http://clots").searchParams.get("name");
  if (fromQuery !== null && fromQuery.trim() !== "") {
    return fromQuery;
  }

  const fromHeader = request.headers["x-filename"];
  if (fromHeader !== undefined && fromHeader.trim() !== "") {
    return safeDecodeHeader(fromHeader);
  }

  return "file";
};

/**
 * Reads a request stream into a single `Uint8Array`, aborting immediately when the cumulative size
 * crosses `maxBytes` so an oversized upload cannot buffer unbounded data in memory.
 */
const readBoundedBody = <E>(
  stream: Stream.Stream<Uint8Array, E>,
  maxBytes: number,
): Effect.Effect<Uint8Array, typeof PAYLOAD_TOO_LARGE | E> =>
  Effect.suspend(() => {
    const chunks: Array<Uint8Array> = [];
    let total = 0;

    return stream.pipe(
      Stream.runForEach((chunk) => {
        total += chunk.byteLength;
        if (total > maxBytes) {
          return Effect.fail(PAYLOAD_TOO_LARGE);
        }

        chunks.push(chunk);

        return Effect.void;
      }),
      Effect.map(() => {
        if (chunks.length === 0) {
          return new Uint8Array(0);
        }

        if (chunks.length === 1) {
          return chunks[0]!;
        }

        const merged = new Uint8Array(total);
        let offset = 0;
        for (const chunk of chunks) {
          merged.set(chunk, offset);
          offset += chunk.byteLength;
        }

        return merged;
      }),
    );
  });

/** Serves the bytes of an attachment, so that the thread can show the image or link the file. */
const GetAttachmentRoute = HttpRouter.add(
  "GET",
  `${ATTACHMENTS_PATH}/:botId/:attachmentId`,
  Effect.gen(function* () {
    const bots = yield* BotRepository;
    const { botId, attachmentId } = yield* HttpRouter.params;

    if (attachmentId === undefined) {
      return notFound;
    }

    const bot = yield* bots.find(botId as BotId);
    if (bot === undefined) {
      return notFound;
    }

    const filePath = findAttachmentFile(bot.workingDirectory, attachmentId);
    if (filePath === undefined) {
      return notFound;
    }

    // An attachment id names one file that never changes, so the browser keeps it and a remount shows it at once.
    return yield* HttpServerResponse.file(filePath, {
      headers: { "cache-control": "private, max-age=31536000, immutable" },
    }).pipe(Effect.orElseSucceed(() => notFound));
  }),
);

/** Accepts a raw binary attachment upload for a bot and stores it for a subsequent `SendMessage`. */
const UploadAttachmentRoute = HttpRouter.add(
  "POST",
  `${ATTACHMENTS_PATH}/:botId`,
  Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest;
    const headers = corsHeaders(request);
    const bots = yield* BotRepository;
    const { botId } = yield* HttpRouter.params;

    if (botId === undefined) {
      return HttpServerResponse.empty({ status: 404, headers });
    }

    const bot = yield* bots.find(botId as BotId);
    if (bot === undefined) {
      return HttpServerResponse.empty({ status: 404, headers });
    }

    // Reject requests that already declare a body larger than the upload limit before reading any bytes.
    const declaredLength = Number(request.headers["content-length"]);
    if (Number.isFinite(declaredLength) && declaredLength > MAX_UPLOAD_BYTES) {
      return HttpServerResponse.empty({
        status: 413,
        headers: { ...headers, connection: "close" },
      });
    }

    const bodyResult = yield* readBoundedBody(request.stream, MAX_UPLOAD_BYTES).pipe(
      Effect.map((bytes) => ({ ok: true as const, bytes })),
      Effect.catch((error) =>
        Effect.succeed({
          ok: false as const,
          status: error === PAYLOAD_TOO_LARGE ? 413 : 400,
        }),
      ),
    );

    if (!bodyResult.ok) {
      return HttpServerResponse.empty({
        status: bodyResult.status,
        headers: bodyResult.status === 413 ? { ...headers, connection: "close" } : headers,
      });
    }

    const name = extractFilename(request);
    const mediaType = request.headers["content-type"];
    const saved = saveAttachment(bot.workingDirectory, bodyResult.bytes, name, mediaType, {
      writeMeta: true,
    });

    return HttpServerResponse.jsonUnsafe(saved.attachment, { status: 201, headers });
  }),
);

/** Answers browser CORS preflight checks for cross-origin binary uploads across linked servers. */
const OptionsAttachmentRoute = HttpRouter.add(
  "OPTIONS",
  `${ATTACHMENTS_PATH}/:botId`,
  Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest;

    return HttpServerResponse.empty({ status: 204, headers: corsHeaders(request, true) });
  }),
);

/** Serves stored attachments and accepts raw binary uploads at `/attachments/:botId`. */
export const AttachmentRouteLayer = Layer.mergeAll(
  GetAttachmentRoute,
  UploadAttachmentRoute,
  OptionsAttachmentRoute,
);
