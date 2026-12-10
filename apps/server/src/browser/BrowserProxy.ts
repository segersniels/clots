import { BROWSER_STREAM_PATH, type BotId } from "@clots/contracts";
import { BunHttpServerRequest } from "@effect/platform-bun";
import { Effect } from "effect";
import { HttpRouter, HttpServerResponse } from "effect/http";

import { BotRepository } from "../bots/BotRepository.ts";
import { BotSessions } from "../bots/BotSessions.ts";
import { bringToFront, readPages, takeSharpPicture } from "./BotChrome.ts";
import { adoptNewTabs, devToolsPort } from "./BrowserEnvironment.ts";

/** The time between two looks at the titles and addresses of the bot's pages while a client watches. */
const PAGE_POLL_MS = 500;

/**
 * The time without a change of the page after which the client gets a sharp picture of it. A text
 * cursor blinks each 500 ms, and a shorter time makes the page change between soft and sharp on each blink.
 */
const STILL_PAGE_MS = 700;

/** The default frame rate asked of agent-browser before a client states its own. */
const DEFAULT_MAX_FPS = 10;

/**
 * Frame rates above this value indicate take-over mode for older clients that do not send `sharp`
 * explicitly in their config message.
 */
const SHARP_FPS_THRESHOLD = 10;

/** The start of a frame message of agent-browser, which puts the picture first. */
const FRAME_START = '{"data":"';

/** The tabs as agent-browser lists them, with the fields that clots takes from Chrome. */
interface TabList {
  readonly tabs: ReadonlyArray<{
    readonly targetId: string;
    readonly active: boolean;
    readonly title: string;
    readonly url: string;
  }>;
}

/** The subset of frame details from agent-browser that clients read. */
interface RawFrameDetails {
  readonly seq?: unknown;
  readonly metadata?: {
    readonly deviceWidth?: unknown;
    readonly deviceHeight?: unknown;
  };
}

/**
 * Trims frame details to only the fields that clients read (`type`, optional `seq`, and
 * `metadata: { deviceWidth, deviceHeight }`), dropping unused CDP metadata fields on every frame.
 */
export const trimFrameDetails = (details: RawFrameDetails, includeSeq: boolean) =>
  JSON.stringify({
    type: "frame",
    ...(includeSeq && typeof details.seq === "number" ? { seq: details.seq } : {}),
    metadata: {
      deviceWidth: details.metadata?.deviceWidth,
      deviceHeight: details.metadata?.deviceHeight,
    },
  });

/** Reads optional stream settings from the WebSocket request URL. */
const parseInitialStreamOptions = (requestUrl: string) => {
  const params = new URL(requestUrl, "http://127.0.0.1").searchParams;
  const rawMaxFps = Number(params.get("maxFps"));
  const initialMaxFps =
    Number.isInteger(rawMaxFps) && rawMaxFps >= 1 && rawMaxFps <= 120 ? rawMaxFps : DEFAULT_MAX_FPS;
  const rawSharp = params.get("sharp");

  if (rawSharp === "true" || rawSharp === "1") {
    return { initialMaxFps, initialSharp: true };
  }

  if (rawSharp === "false" || rawSharp === "0") {
    return { initialMaxFps, initialSharp: false };
  }

  return { initialMaxFps, initialSharp: initialMaxFps > SHARP_FPS_THRESHOLD };
};

/** Options for tuning the browser proxy timings in tests. */
export interface BrowserProxyOptions {
  readonly stillPageMs?: number;
  readonly pagePollMs?: number;
}

/**
 * Builds the route that relays a bot's agent-browser stream to a client. agent-browser accepts only
 * loopback clients, so the clots server is the bridge. Frames go to the client, and input and frame
 * acks go back.
 *
 * A frame goes out in two messages: its trimmed details as text, then its picture as bytes. The
 * picture arrives here as base64 text, which is a third larger than the bytes.
 */
export const makeBrowserProxyLayer = (options?: BrowserProxyOptions) => {
  const stillPageMs = options?.stillPageMs ?? STILL_PAGE_MS;
  const pagePollMs = options?.pagePollMs ?? PAGE_POLL_MS;

  return HttpRouter.add(
    "GET",
    `${BROWSER_STREAM_PATH}/:botId`,
    Effect.fn(function* (request) {
      const bots = yield* BotRepository;
      const sessions = yield* BotSessions;
      const { botId } = yield* HttpRouter.params;
      const bot = yield* bots.find(botId as BotId);
      if (bot === undefined) {
        return HttpServerResponse.empty({ status: 404 });
      }

      const { initialMaxFps, initialSharp } = parseInitialStreamOptions(request.url);
      // Browser frames are already-compressed JPEGs, so declining permessage-deflate avoids wasting CPU and per-socket compressor memory.
      BunHttpServerRequest.toBunServerRequest(request).headers.delete("sec-websocket-extensions");
      const socket = yield* request.upgrade;
      yield* sessions.watchBrowser(bot.id);
      const writer = yield* socket.writer;
      const reader = yield* socket.reader;
      const services = yield* Effect.context();

      // The client acks each frame, so the browser never sends more than the link can carry.
      const upstream = yield* Effect.acquireRelease(
        Effect.sync(
          () =>
            new WebSocket(
              `ws://127.0.0.1:${bot.browserStreamPort}/?pacing=ack&maxFps=${initialMaxFps}`,
            ),
        ),
        (opened) => Effect.sync(() => opened.close()),
      );

      const send = (text: string) =>
        Effect.runForkWith(services)(Effect.ignore(writer.write(text)));

      let sharp = initialSharp;
      let paused = false;

      /**
       * agent-browser keeps the titles and addresses from its last command, and Chrome sends no event
       * when a page sets its title. So the tabs go out with what Chrome shows now, when agent-browser
       * lists them and twice a second, and only when something changed.
       */
      let listed: TabList | undefined;
      let sent = "";
      /** The pages that agent-browser was asked to take, so each new tab costs one command. */
      const adopted = new Set<string>();

      const sendTabs = async () => {
        if (paused || listed === undefined) {
          return;
        }

        const pages = await readPages(devToolsPort(bot));

        // A link that opens a new tab moves the operator there, as in a normal browser.
        const { tabs: listedTabs } = listed;
        const unlisted = pages.filter(
          (page) =>
            !adopted.has(page.targetId) &&
            !listedTabs.some((tab) => tab.targetId === page.targetId),
        );

        if (unlisted.length > 0) {
          unlisted.forEach((page) => adopted.add(page.targetId));
          void adoptNewTabs(bot);
        }

        const tabs = listed.tabs.map((tab) => {
          const page = pages.find((each) => each.targetId === tab.targetId);

          return page === undefined ? tab : { ...tab, title: page.title, url: page.url };
        });
        const text = JSON.stringify({ ...listed, tabs });

        if (text === sent) {
          return;
        }

        sent = text;
        send(text);
      };

      yield* Effect.acquireRelease(
        Effect.sync(() => setInterval(() => void sendTabs(), pagePollMs)),
        (timer) => Effect.sync(() => clearInterval(timer)),
      );

      /** The page that this stream last brought to the front. */
      let frontTargetId: string | undefined;
      let lastPicture = "";
      let lastSharpDetails = "";
      let lastSharpPicture: Uint8Array | undefined;
      let changes = 0;
      let stillTimer: ReturnType<typeof setTimeout> | undefined;
      yield* Effect.addFinalizer(() => Effect.sync(() => clearTimeout(stillTimer)));

      /** Sends the details and the picture of a frame in one go, so the client always gets the details first. */
      const sendPicture = (details: string, picture: Uint8Array) =>
        Effect.runForkWith(services)(
          Effect.ignore(Effect.andThen(writer.write(details), writer.write(picture))),
        );

      /** Sends a sharp picture of the page that the client watches, unless the page changed in the meantime. */
      const sendSharpPicture = async () => {
        if (!sharp || paused || lastSharpDetails === "") {
          return;
        }

        const page = listed?.tabs.find((tab) => tab.active);
        if (page === undefined) {
          return;
        }

        const changesBefore = changes;
        const picture = await takeSharpPicture(devToolsPort(bot), page.targetId);
        if (!sharp || paused || picture === undefined || changes !== changesBefore) {
          return;
        }

        // The client still shows this sharp picture, because no moving frame went out since.
        if (lastSharpPicture !== undefined && Buffer.compare(picture, lastSharpPicture) === 0) {
          return;
        }

        lastSharpPicture = picture;
        // The picture has no number, so the client does not ack it.
        sendPicture(lastSharpDetails, picture);
      };

      /** Schedules a sharp capture once the page settles, only when sharp pictures are enabled and active. */
      const scheduleSharpPicture = () => {
        clearTimeout(stillTimer);
        stillTimer = undefined;
        if (!sharp || paused || lastSharpDetails === "") {
          return;
        }

        stillTimer = setTimeout(() => void sendSharpPicture(), stillPageMs);
      };

      upstream.addEventListener("message", (event) => {
        const text = String(event.data);

        if (text.startsWith(FRAME_START)) {
          const pictureEnd = text.lastIndexOf('","metadata":');
          if (pictureEnd === -1) {
            return;
          }

          const picture = text.slice(FRAME_START.length, pictureEnd);
          const rawDetails = JSON.parse(`{${text.slice(pictureEnd + 2)}`) as RawFrameDetails;

          // The browser sends the same picture again and again while the page is still. The client has it, so the ack comes from here.
          if (picture === lastPicture) {
            upstream.send(JSON.stringify({ type: "ack", seq: rawDetails.seq }));

            return;
          }

          lastPicture = picture;
          lastSharpDetails = trimFrameDetails(rawDetails, false);
          // The moving frame replaces the sharp picture on the client, so the next sharp picture must go out.
          lastSharpPicture = undefined;
          changes += 1;
          sendPicture(trimFrameDetails(rawDetails, true), Buffer.from(picture, "base64"));
          scheduleSharpPicture();

          return;
        }

        // A frame is base64 inside quotes, so only a tabs message can hold this text.
        if (!text.includes('"type":"tabs"')) {
          send(text);

          return;
        }

        listed = JSON.parse(text);
        void sendTabs();

        // Chrome can restore its tabs with another one in front of the page that agent-browser drives.
        const active = listed?.tabs.find((tab) => tab.active);
        if (active === undefined || active.targetId === frontTargetId) {
          return;
        }

        frontTargetId = active.targetId;
        void bringToFront(devToolsPort(bot), active.targetId);
      });

      // The bot has no browser yet, or closed it. The client connects again later.
      const upstreamClosed = Effect.callback<void>((resume) => {
        upstream.addEventListener("close", () => resume(Effect.void));
        upstream.addEventListener("error", () => resume(Effect.void));
      });

      // The client asks for its frame rate as soon as its own socket opens, which is often before this one is.
      const early: Array<string> = [];
      upstream.addEventListener("open", () =>
        early.splice(0).forEach((text) => upstream.send(text)),
      );

      const sendUpstream = (text: string) => {
        if (upstream.readyState === WebSocket.CONNECTING) {
          early.push(text);
        } else if (upstream.readyState === WebSocket.OPEN) {
          upstream.send(text);
        }
      };

      /** Handles proxy-level config flags (`sharp`, `paused`) and forwards only agent-browser fields upstream. */
      const handleClientMessage = (chunk: string) => {
        if (!chunk.includes('"config"')) {
          sendUpstream(chunk);

          return;
        }

        let parsed: unknown;
        try {
          parsed = JSON.parse(chunk);
        } catch {
          sendUpstream(chunk);

          return;
        }

        if (
          typeof parsed !== "object" ||
          parsed === null ||
          (parsed as { readonly type?: unknown }).type !== "config"
        ) {
          sendUpstream(chunk);

          return;
        }

        const config = parsed as {
          readonly maxFps?: unknown;
          readonly pacing?: unknown;
          readonly sharp?: unknown;
          readonly paused?: unknown;
        };
        const wasSharp = sharp;
        const wasPaused = paused;

        if (typeof config.sharp === "boolean") {
          sharp = config.sharp;
        } else if (typeof config.maxFps === "number") {
          // Older clients omit `sharp`; only take-over uses a higher frame rate than previews.
          sharp = config.maxFps > SHARP_FPS_THRESHOLD;
        }

        if (typeof config.paused === "boolean") {
          paused = config.paused;
        }

        if (!sharp || paused) {
          clearTimeout(stillTimer);
          stillTimer = undefined;
        } else if ((!wasSharp || wasPaused) && lastSharpDetails !== "") {
          scheduleSharpPicture();
        }

        if (wasPaused && !paused) {
          void sendTabs();
        }

        const upstreamConfig: Record<string, unknown> = { type: "config" };
        let hasUpstreamField = false;

        if (typeof config.maxFps === "number") {
          upstreamConfig.maxFps = config.maxFps;
          hasUpstreamField = true;
        }

        if (typeof config.pacing === "string") {
          upstreamConfig.pacing = config.pacing;
          hasUpstreamField = true;
        }

        if (hasUpstreamField) {
          sendUpstream(JSON.stringify(upstreamConfig));
        }
      };

      const forwardInput = Effect.gen(function* () {
        while (true) {
          for (const chunk of yield* reader.pull) {
            if (typeof chunk !== "string") {
              continue;
            }

            handleClientMessage(chunk);
          }
        }
      });

      yield* Effect.raceFirst(upstreamClosed, Effect.ignore(forwardInput));

      return HttpServerResponse.empty();
    }),
  );
};

/** Relays a bot's agent-browser stream to a client with production timings. */
export const BrowserProxyLayer = makeBrowserProxyLayer();
