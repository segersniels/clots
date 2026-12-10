import { BOT_FILES_PATH, type BotId } from "@clots/contracts";
import { Effect } from "effect";
import { HttpRouter, HttpServerResponse } from "effect/http";
import { realpathSync, statSync } from "node:fs";
import { isAbsolute, relative } from "node:path";

import { browserProfile } from "../browser/BrowserEnvironment.ts";
import { BotRepository } from "./BotRepository.ts";
import { fileContentType, withConditionalNotModified } from "./ConditionalResponse.ts";

const notFound = HttpServerResponse.empty({ status: 404 });

/** Matches the one byte range that a video player asks for, such as `bytes=0-` or `bytes=1000-1999`. */
const BYTE_RANGE = /^bytes=(\d*)-(\d*)$/;

/** Checks whether a real path lies inside a real directory, so a `..` or a link cannot lead out of it. */
const isInside = (path: string, directory: string) => {
  const fromDirectory = relative(directory, path);

  return fromDirectory !== "" && !fromDirectory.startsWith("..") && !isAbsolute(fromDirectory);
};

/** Resolves a path to its real path, or `undefined` when the file does not exist. */
const realPath = (path: string) => {
  try {
    return realpathSync(path);
  } catch {
    return undefined;
  }
};

/** Resolves each existing directory to its real path and leaves out the missing ones. */
const realDirectories = (directories: ReadonlyArray<string | null>) =>
  directories.flatMap((directory) => {
    const real = directory === null ? undefined : realPath(directory);

    return real === undefined ? [] : [real];
  });

/**
 * Serves a file that a bot shows in its reply with markdown image syntax: `/files/<botId>?path=<absolute path>`.
 * A file in the bot's project directory or in the notes directory of any bot on this server passes,
 * because bots show each other's screenshots, also in the messages that they send each other. The
 * browser profiles hold the logins, so no file in one passes. The route answers a byte range,
 * because a phone plays a video only in parts.
 */
export const BotFileRouteLayer = HttpRouter.add(
  "GET",
  `${BOT_FILES_PATH}/:botId`,
  Effect.fn(
    function* (request) {
      const bots = yield* BotRepository;
      const { botId } = yield* HttpRouter.params;
      const requested = new URL(request.url, "http://clots").searchParams.get("path");

      if (requested === null || !isAbsolute(requested)) {
        return notFound;
      }

      const bot = yield* bots.find(botId as BotId);
      if (bot === undefined) {
        return notFound;
      }

      const all = yield* bots.list;
      const path = realPath(requested);
      const roots = realDirectories([
        bot.projectDirectory,
        ...all.map((each) => each.workingDirectory),
      ]);
      const profiles = realDirectories(all.map(browserProfile));

      if (
        path === undefined ||
        !roots.some((root) => isInside(path, root)) ||
        profiles.some((profile) => isInside(path, profile))
      ) {
        return notFound;
      }

      const contentType = fileContentType(path);
      const range = BYTE_RANGE.exec(request.headers.range ?? "");

      if (range === null) {
        const response = yield* HttpServerResponse.file(path, {
          contentType,
          headers: { "accept-ranges": "bytes", "cache-control": "private, no-cache" },
        });

        return withConditionalNotModified(request, response);
      }

      const size = statSync(path).size;

      // A range without a start, such as `bytes=-500`, asks for the last bytes of the file.
      const [, startText = "", endText = ""] = range;
      const start = startText === "" ? Math.max(size - Number(endText), 0) : Number(startText);
      const end =
        startText === "" || endText === "" ? size - 1 : Math.min(Number(endText), size - 1);

      if (start > end || start >= size) {
        return HttpServerResponse.empty({
          status: 416,
          headers: { "content-range": `bytes */${size}` },
        });
      }

      return yield* HttpServerResponse.file(path, {
        status: 206,
        contentType,
        offset: start,
        bytesToRead: end - start + 1,
        headers: {
          "accept-ranges": "bytes",
          "cache-control": "private, no-cache",
          "content-range": `bytes ${start}-${end}/${size}`,
        },
      });
    },
    Effect.orElseSucceed(() => notFound),
  ),
);
