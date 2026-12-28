import type { BrowserAction, ThreadLiveState } from "@clots/contracts";
import { Effect } from "effect";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";

import type { StoredBot } from "../bots/BotRepository.ts";
import { runtimePaths } from "../paths.ts";
import {
  closeChrome,
  realAgentBrowser,
  SCREEN_SIZE,
  stopLoading,
  type BotChrome,
} from "./BotChrome.ts";
import { installBrowser, installedBrowser } from "./BrowserInstall.ts";

/** The directory that holds the real `agent-browser` CLI. */
const agentBrowserBin = dirname(runtimePaths.agentBrowser);

/** The directory of the `agent-browser` wrapper that starts the bot's own Chrome before each command. */
const clotsBin = runtimePaths.wrapperDirectory;

/** The distance from a bot's stream port to the DevTools port of its Chrome. */
const DEVTOOLS_PORT_OFFSET = 1000;

/** The app bundles where macOS keeps Chrome and Chromium. Neither puts a command on PATH. */
const MAC_BROWSERS = [
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
];

/** The Chrome of the host, which clots prefers to its own Chrome for Testing. */
const systemBrowser =
  Bun.which("chromium") ??
  Bun.which("google-chrome") ??
  MAC_BROWSERS.find((path) => existsSync(path));

/** The platform part of a normal Chrome user agent on each host system. */
const PLATFORM_TOKENS: Partial<Record<NodeJS.Platform, string>> = {
  linux: "X11; Linux x86_64",
  darwin: "Macintosh; Intel Mac OS X 10_15_7",
};

/**
 * Builds the user agent of a normal Chrome of the same version as `executable`. Headless Chrome
 * calls itself HeadlessChrome, and sites such as x.com refuse it. Returns `undefined` when the
 * version or the platform is unknown, so the browser keeps its own user agent.
 */
const normalUserAgent = (executable: string | undefined) => {
  const platform = PLATFORM_TOKENS[process.platform];
  if (executable === undefined || platform === undefined) {
    return undefined;
  }

  const version = Bun.spawnSync([executable, "--version"], { stderr: "ignore" }).stdout.toString();
  const major = /(\d+)\.\d+\.\d+/.exec(version)?.[1];
  if (major === undefined) {
    return undefined;
  }

  return `Mozilla/5.0 (${platform}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`;
};

/** The Chrome that clots starts for each bot. Without one, agent-browser launches its own Chrome. */
let executable = process.env.AGENT_BROWSER_EXECUTABLE_PATH ?? systemBrowser ?? installedBrowser();

/** The user agent of every bot browser. The server reads the Chrome version when it finds the Chrome. */
let userAgent = normalUserAgent(executable);

/**
 * Downloads clots's own Chrome when the host has none. `clots up` already does this, so this
 * covers a server that started without it, such as a source checkout or an older installation.
 */
export const ensureBrowser = Effect.promise(async () => {
  if (executable !== undefined) {
    return;
  }

  executable = await installBrowser();
  userAgent = normalUserAgent(executable);
});

/** Tells which Chrome the bots get, or `undefined` when agent-browser must launch its own. */
export const browserExecutable = () => executable;

/** The DevTools port of the bot's own Chrome. */
export const devToolsPort = (bot: StoredBot) => bot.browserStreamPort + DEVTOOLS_PORT_OFFSET;

/** The Chrome profile of the bot, which keeps its logins. */
export const browserProfile = (bot: StoredBot) => join(bot.workingDirectory, ".browser-profile");

/** Describes the bot's own Chrome, or `undefined` when agent-browser launches its own. */
export const botChrome = (bot: StoredBot): BotChrome | undefined =>
  executable === undefined
    ? undefined
    : { executable, port: devToolsPort(bot), profile: browserProfile(bot), userAgent };

/**
 * Builds the variables that give a bot its own browser: one agent-browser session, one persistent
 * profile for logins, and one fixed stream port that the clots server can find.
 */
export const makeBrowserEnvironment = (bot: StoredBot): Record<string, string> => {
  const profile = browserProfile(bot);
  const shared = {
    AGENT_BROWSER_SESSION: bot.id,
    AGENT_BROWSER_STREAM_PORT: String(bot.browserStreamPort),
    // The stream sends each frame as a JPEG picture. A lower quality than the default of 80 makes the frames smaller.
    AGENT_BROWSER_STREAM_QUALITY: "65",
    // Cap streaming frames to logical viewport pixels. Still take-over pages still get full-density sharp captures.
    AGENT_BROWSER_STREAM_MAX_WIDTH: String(SCREEN_SIZE.width),
    AGENT_BROWSER_STREAM_MAX_HEIGHT: String(SCREEN_SIZE.height),
    // The warning about an old Chrome tells bots to run `agent-browser install`, which does not update the host's Chrome.
    AGENT_BROWSER_NO_VERSION_CHECK: "1",
  };

  // Without a Chrome on the host, agent-browser launches its own, which sites can tell is automated.
  if (executable === undefined) {
    return {
      ...shared,
      PATH: `${agentBrowserBin}:${process.env.PATH ?? ""}`,
      AGENT_BROWSER_PROFILE: profile,
      AGENT_BROWSER_ARGS: "--force-device-scale-factor=2",
    };
  }

  // The wrapper comes first in PATH, so each agent-browser command starts the bot's Chrome and attaches to it.
  return {
    ...shared,
    PATH: `${clotsBin}:${dirname(process.execPath)}:${process.env.PATH ?? ""}`,
    AGENT_BROWSER_CDP: String(devToolsPort(bot)),
    CLOTS_BROWSER_PORT: String(devToolsPort(bot)),
    CLOTS_BROWSER_EXECUTABLE: executable,
    CLOTS_BROWSER_PROFILE: profile,
    ...(userAgent === undefined ? {} : { CLOTS_BROWSER_USER_AGENT: userAgent }),
  };
};

/**
 * Lets agent-browser go of the bot's Chrome, which keeps its pages. The recordings and the logs of
 * agent-browser end with it, and the bot's next command attaches again.
 */
export const detachAgentBrowser = (bot: StoredBot) =>
  Bun.spawn([realAgentBrowser, "close"], {
    env: { ...process.env, ...makeBrowserEnvironment(bot) },
    stdout: "ignore",
    stderr: "ignore",
  }).exited;

/**
 * Closes the bot's browser. That frees its stream port for the next bot and stops Chromium from
 * writing to the bot's profile. A browser that hangs does not block the caller for long.
 */
export const closeBrowser = (bot: StoredBot) =>
  Effect.promise(async () => {
    // agent-browser only lets go of a Chrome that it did not launch, so clots closes the bot's Chrome itself.
    await detachAgentBrowser(bot);
    await closeChrome(devToolsPort(bot), browserProfile(bot));
  }).pipe(Effect.timeout("15 seconds"), Effect.ignore);

/** How long a bot's browser stays open without use. Each Chrome holds hundreds of MB. */
export const BROWSER_IDLE_MS = 30 * 60 * 1000;

/**
 * Checks whether a bot's browser was not used for the idle time. A turn, a background task, a
 * handoff or login request that waits for the operator, and a client that watches the browser all
 * use it. `usedAt` is the last moment that one of them stopped.
 */
export const isBrowserIdle = (
  live: ThreadLiveState,
  watchers: number,
  usedAt: number,
  now: number,
) =>
  live.status === "idle" &&
  live.tasks.length === 0 &&
  live.handoff === null &&
  live.loginRequest === null &&
  watchers === 0 &&
  now - usedAt >= BROWSER_IDLE_MS;

/** Builds the agent-browser arguments of a take-over action. The tab actions are operations of its `tab` command. */
const commandFor = (action: BrowserAction, target: string | undefined) => {
  const targetArgs = target === undefined ? [] : [target];

  if (action === "newTab") {
    return ["tab", "new"];
  }

  if (action === "closeTab") {
    return ["tab", "close", ...targetArgs];
  }

  // A bot can resize its page, for example to check a phone layout. Scale 2 keeps the frames sharp, as the Chrome flags do.
  if (action === "resetViewport") {
    return ["set", "viewport", String(SCREEN_SIZE.width), String(SCREEN_SIZE.height), "2"];
  }

  return [action, ...targetArgs];
};

/** Runs one agent-browser command for the bot and waits until it ends. */
const runAgentBrowser = async (bot: StoredBot, args: ReadonlyArray<string>) => {
  // The wrapper starts the bot's Chrome first, as it does for the bot's own commands.
  const command = Bun.spawn(
    [executable === undefined ? realAgentBrowser : join(clotsBin, "agent-browser"), ...args],
    {
      env: { ...process.env, ...makeBrowserEnvironment(bot) },
      stdout: "ignore",
      stderr: "ignore",
    },
  );
  await command.exited;
};

/** Navigates the bot's browser for the take-over toolbar. A browser that hangs does not block the caller for long. */
export const navigateBrowser = (
  bot: StoredBot,
  action: BrowserAction,
  target: string | undefined,
) =>
  Effect.promise(async () => {
    // agent-browser runs one command at a time, so a stop goes to the page over DevTools, past the navigation that waits.
    if (action === "stop") {
      if (executable !== undefined && target !== undefined) {
        await stopLoading(devToolsPort(bot), target);
      }

      return;
    }

    // An address or a tab without its target has nowhere to go. A close without a tab would close the current one.
    if ((action === "open" || action === "tab" || action === "closeTab") && target === undefined) {
      return;
    }

    await runAgentBrowser(bot, commandFor(action, target));
  }).pipe(Effect.timeout("60 seconds"), Effect.ignore);

/**
 * Makes agent-browser take a tab that a page opened, such as a link with `target="_blank"`.
 * agent-browser sees a new tab only at its next command, and until then it streams the old tab,
 * which Chrome no longer paints.
 */
export const adoptNewTabs = (bot: StoredBot) => runAgentBrowser(bot, ["tab", "list"]);
