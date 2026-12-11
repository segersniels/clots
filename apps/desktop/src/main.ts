import { findProbeError, SERVER_PATH, type ConnectResult } from "@clots/contracts";
import { isNewerVersion } from "@clots/contracts/version";
import {
  app,
  BrowserWindow,
  ipcMain,
  Menu,
  MenuItem,
  nativeTheme,
  net,
  shell,
  type IpcMainInvokeEvent,
} from "electron";
import { execFile } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import {
  cancelLogin,
  installedVersion,
  installServer,
  allowServerStart,
  LOCAL_SERVER_URL,
  loginClaude,
  operatorServerRuns,
  quitServer,
  runChecks,
  runServer,
} from "./local.ts";
import { prepareSpeech, speechAvailable, transcribe } from "./speech.ts";
import {
  checkForUpdates,
  downloadUpdate,
  installUpdate,
  startUpdates,
  updateState,
} from "./updates.ts";

// The app menu shows the name in About, Hide and Quit. The data folder stays where versions named after the package kept it.
app.setPath("userData", app.getPath("userData"));
app.setName("Clots");

// A second copy would stop the server of the first copy. It shows the open window instead and exits.
if (!app.requestSingleInstanceLock()) {
  process.exit(0);
}

/** Resolves a file of the app. The bundler replaces `__dirname`, so the app path is the anchor. */
const appFile = (path: string) => join(app.getAppPath(), path);
const configPath = () => join(app.getPath("userData"), "config.json");

/** The app's bundle id. It must match `build.appId` in package.json, which macOS files the app's settings under. */
const BUNDLE_ID = "foo.clots.desktop";

/** The web client reads this tag to make room for the window frame, and to offer a newer app. */
const USER_AGENT_TAG = ` clots-desktop/${process.platform === "darwin" ? "mac" : "other"}/${app.getVersion()}`;

/**
 * How the operator chose to run clots at the first start. A `local` app runs its own server, and
 * the page may add servers of other machines. A `remote` app runs no server and shows one server of
 * another machine.
 */
interface Config {
  readonly mode: "local" | "remote";
  readonly serverUrl: string;
}

const readConfig = (): Config | undefined => {
  try {
    const { mode = "remote", serverUrl } = JSON.parse(readFileSync(configPath(), "utf8"));

    return typeof serverUrl === "string" ? { mode, serverUrl } : undefined;
  } catch {
    return undefined;
  }
};

/** The Server menu item that sets up a server on this machine. Only an app without one shows it. */
const RUN_ON_THIS_MACHINE_ITEM = "run-on-this-machine";

/** Shows the Server menu item that sets up a server on this machine only in `remote` mode. */
const showRunOnThisMachineItem = (mode: Config["mode"] | undefined) => {
  const item = Menu.getApplicationMenu()?.getMenuItemById(RUN_ON_THIS_MACHINE_ITEM);

  if (item) {
    item.visible = mode === "remote";
  }
};

const writeConfig = (config: Config) => {
  mkdirSync(dirname(configPath()), { recursive: true });
  writeFileSync(configPath(), JSON.stringify(config));
  showRunOnThisMachineItem(config.mode);
};

/** Tells whether a page belongs to the clots server that the operator chose. */
const isServerPage = (url: string | undefined) => {
  const serverUrl = readConfig()?.serverUrl;

  return (
    url !== undefined &&
    serverUrl !== undefined &&
    new URL(url).origin === new URL(serverUrl).origin
  );
};

let window: BrowserWindow | undefined;

/** Set when the app quits, so the window closes for real instead of hiding. */
let quitting = false;

/**
 * Shows the setup page. `query` opens a given screen, such as the remote screen with its last error.
 * A name can repeat, such as `addServer` for each server that the page adds later.
 */
const showSetup = (query: ReadonlyArray<readonly [string, string]> = []) =>
  window?.loadFile(appFile("resources/setup/setup.html"), {
    search: new URLSearchParams(query.map(([name, value]) => [name, value])).toString(),
  });

/**
 * Shows the web client that the clots server serves. The app holds no copy of the client. The page
 * skips the cache, because a server from before clots sent a cache rule can leave an old page in it.
 */
const showServer = (serverUrl: string) =>
  window?.loadURL(serverUrl, { extraHeaders: "pragma: no-cache\n" });

/** Opens a server of another machine alone. The app runs no server of its own. */
const openRemote = (serverUrl: string) => {
  writeConfig({ mode: "remote", serverUrl });

  return showServer(serverUrl);
};

/** Opens the app's own server. `addServers` are servers on other machines that the page adds to its list. */
const openLocal = (addServers: ReadonlyArray<string> = []) => {
  writeConfig({ mode: "local", serverUrl: LOCAL_SERVER_URL });
  const search = new URLSearchParams(addServers.map((server) => ["addServer", server]));

  return showServer(addServers.length === 0 ? LOCAL_SERVER_URL : `${LOCAL_SERVER_URL}/?${search}`);
};

const createWindow = () => {
  window = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 420,
    minHeight: 480,
    // The window shows this color before the splash draws, so it follows the system, as the splash does.
    backgroundColor: nativeTheme.shouldUseDarkColors ? "#111112" : "#fbfbfb",
    titleBarStyle: process.platform === "darwin" ? "hiddenInset" : "default",
    webPreferences: { preload: appFile("dist/preload.cjs") },
  });
  const { webContents } = window;
  webContents.setUserAgent(webContents.getUserAgent() + USER_AGENT_TAG);

  // On macOS the app keeps running in the dock after the close button. The page stays alive, so it still sends notifications.
  window.on("close", (event) => {
    if (process.platform !== "darwin" || quitting) {
      return;
    }

    event.preventDefault();
    window?.hide();
  });

  // The server does not answer. The app's own server gets its checklist again, which starts it. A server of another machine shows the error.
  webContents.on("did-fail-load", (_event, code, description, url, isMainFrame) => {
    // Code -3 means that a newer navigation replaced this one.
    const replaced = code === -3;

    if (!isMainFrame || replaced || !isServerPage(url)) {
      return;
    }

    if (readConfig()?.mode === "local") {
      void showSetup([["screen", "local"]]);

      return;
    }

    void showSetup([
      ["screen", "remote"],
      ["address", new URL(url).host],
      ["error", `net::${description}`],
    ]);
  });

  /** Only the clots server and the setup page show in the app. Other links open in the browser. */
  const isInApp = (url: string) => url.startsWith("file:") || isServerPage(url);

  webContents.on("will-navigate", (event, url) => {
    if (isInApp(url)) {
      return;
    }

    event.preventDefault();
    void shell.openExternal(url);
  });

  webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url);

    return { action: "deny" };
  });

  void showStart();
};

/**
 * Opens what the operator chose. Every start after the first shows the splash until the server's
 * page loads, so an app update does not look like a new setup. A local server older than the one in
 * this app gets the new one first, through the setup checklist behind the splash, so an app update
 * also updates the local server. The checklist shows only when a check fails.
 */
const showStart = async () => {
  const config = readConfig();

  if (config === undefined) {
    return showSetup();
  }

  // The splash draws before the next page starts to load, which would cancel it.
  await showSetup([["screen", "splash"]]);

  if (config.mode === "remote") {
    return showServer(config.serverUrl);
  }

  // A server that the operator runs, such as one from `clots up`, keeps its own install and updates.
  if (await operatorServerRuns()) {
    return showServer(config.serverUrl);
  }

  const installed = await installedVersion();

  if (installed !== undefined && isNewerVersion(app.getVersion(), installed)) {
    return showSetup([
      ["screen", "local"],
      ["reinstall", "1"],
      ["splash", "1"],
    ]);
  }

  // The server stops with the app, so it starts with it. When it does not start, the checklist installs it again, and shows why when that fails.
  const started = await runServer().then(
    () => true,
    () => false,
  );

  if (!started) {
    return showSetup([
      ["screen", "local"],
      ["splash", "1"],
    ]);
  }

  return showServer(config.serverUrl);
};

/**
 * Registers a call of the setup page. Only the page from the app's own files may make it, so a
 * remote server's page cannot start programs on this machine.
 */
const handleSetup = <A extends ReadonlyArray<unknown>>(
  channel: string,
  handler: (event: IpcMainInvokeEvent, ...args: A) => unknown,
) =>
  ipcMain.handle(channel, (event, ...args) => {
    if (!event.senderFrame?.url.startsWith("file:")) {
      throw new Error(`${channel} is only for the setup page.`);
    }

    return handler(event, ...(args as unknown as A));
  });

/**
 * Checks a server on another machine, then opens it: added to the app's own server in `local` mode,
 * alone in `remote` mode. Electron's network errors name the cause, such as `net::ERR_NAME_NOT_RESOLVED`.
 */
const connect = async (input: string, mode: Config["mode"]): Promise<ConnectResult> => {
  let serverUrl: string;

  // A bare host name such as `clots.example.ts.net` means HTTPS.
  try {
    serverUrl = new URL(/^https?:\/\//.test(input) ? input : `https://${input}`).origin;
  } catch {
    return { ok: false, code: "Not a valid address" };
  }

  try {
    const response = await net.fetch(serverUrl + SERVER_PATH, {
      signal: AbortSignal.timeout(10_000),
    });

    const code = await findProbeError(response);
    if (code !== null) {
      return { ok: false, code };
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);

    return { ok: false, code: /net::\w+/.exec(message)?.[0] ?? message };
  }

  void (mode === "local" ? openLocal([serverUrl]) : openRemote(serverUrl));

  return { ok: true };
};

/** Brings the window to the front, for a notification click or a second launch of the app. */
const revealWindow = () => {
  // A second launch can come while the app quits, after its window closed for good.
  if (window === undefined || window.isDestroyed()) {
    return;
  }

  if (window.isMinimized()) {
    window.restore();
  }

  window.show();
  app.focus({ steal: true });
};

ipcMain.handle("app:reveal-window", () => revealWindow());
app.on("second-instance", () => revealWindow());

ipcMain.handle("app:set-badge-count", (_event, count: number) => void app.setBadgeCount(count));

ipcMain.handle("app:server-mode", () => readConfig()?.mode);
ipcMain.handle("app:speech-available", () => speechAvailable());
ipcMain.handle("app:prepare-speech", () => prepareSpeech());
ipcMain.handle("app:transcribe", (_event, pcm: unknown) => transcribe(pcm));

/**
 * Asks the helper next to the app's executable whether macOS blocks the app's notifications.
 * A build without the helper, such as `bun run start`, reports that they are allowed.
 */
ipcMain.handle(
  "app:notifications-blocked",
  () =>
    new Promise<boolean>((resolve) => {
      if (process.platform !== "darwin") {
        resolve(false);

        return;
      }

      const helper = join(dirname(process.execPath), "notification-status");
      execFile(helper, { timeout: 5000 }, (error, stdout) =>
        resolve(error === null && stdout.trim() === "denied"),
      );
    }),
);

ipcMain.handle("app:open-notification-settings", () =>
  shell.openExternal(
    `x-apple.systempreferences:com.apple.Notifications-Settings.extension?id=${BUNDLE_ID}`,
  ),
);

/**
 * Shows the checklist for a server on this machine. When it runs, the app opens it with the servers
 * of the page added: the server of another machine first, then the servers that the page added.
 */
const runOnThisMachine = (pageServers: ReadonlyArray<unknown>) => {
  const config = readConfig();

  // Only an app without its own server sets one up. The app menu hides the item otherwise.
  if (config?.mode !== "remote") {
    return;
  }

  // The list comes from a server's page, so only web addresses pass, each once.
  const addServers = new Set([config.serverUrl]);
  for (const server of pageServers) {
    const origin = URL.parse(String(server))?.origin;

    if (origin?.startsWith("http") === true) {
      addServers.add(origin);
    }
  }

  return showSetup([
    ["screen", "local"],
    ...[...addServers].map((server) => ["addServer", server] as const),
  ]);
};

ipcMain.handle("app:run-on-this-machine", (_event, pageServers: unknown) =>
  runOnThisMachine(Array.isArray(pageServers) ? pageServers : []),
);

/** Forgets the server of another machine, so the app asks again where the bots run. */
ipcMain.handle("app:forget-server", () => {
  // The app's own server stays. Only the server of another machine is forgotten.
  if (readConfig()?.mode !== "remote") {
    return;
  }

  rmSync(configPath(), { force: true });
  showRunOnThisMachineItem(undefined);

  return showSetup();
});

/** Set once the app's own server has exited, so the quit that waited for it goes through. */
let serverStopped = false;

/** Stops the app's own server once, also when the operator quits again while it stops. */
let serverStop: Promise<void> | undefined;

/** Stops the app's own server and hides the windows meanwhile, so the quit looks instant. */
const stopServerBeforeQuit = () => {
  for (const openWindow of BrowserWindow.getAllWindows()) {
    openWindow.hide();
  }

  // A server that fails to stop must not keep the app from quitting with its windows hidden.
  serverStop ??= quitServer()
    .catch(() => undefined)
    .then(() => {
      serverStopped = true;
    });

  return serverStop;
};

/** Brings the app back after an update that did not install: the lock, the window and the server. */
const resumeAfterFailedUpdate = () => {
  quitting = false;
  serverStop = undefined;
  serverStopped = false;
  app.requestSingleInstanceLock();
  allowServerStart();
  revealWindow();
  void showStart();
};

ipcMain.handle("app:update-state", () => updateState());
ipcMain.handle("app:check-for-updates", () => checkForUpdates());
ipcMain.handle("app:download-update", () => downloadUpdate());

ipcMain.handle("app:install-update", async () => {
  if (updateState().status !== "ready") {
    return;
  }

  // The window hides on close instead of closing, which would stop the quit that installs the update.
  quitting = true;
  // The server stops first, so the updater's own quit does not wait in before-quit.
  await stopServerBeforeQuit();
  // The AppImage updater starts the new version before this one exits, and the lock would stop it.
  app.releaseSingleInstanceLock();
  installUpdate(resumeAfterFailedUpdate);
});

handleSetup("setup:checks", () => runChecks());
handleSetup("setup:login", () => loginClaude());
handleSetup("setup:cancel-login", () => cancelLogin());
handleSetup("setup:install", (event) =>
  installServer((step) => event.sender.send("setup:install-step", step)),
);
handleSetup("setup:connect", (_event, address: string, mode: Config["mode"]) =>
  connect(address, mode),
);

handleSetup(
  "setup:open-local",
  (_event, addServers?: ReadonlyArray<string>) => void openLocal(addServers),
);

// Leaving the checklist of a later setup opens what the app had before, as at start.
handleSetup("setup:open-start", () => void showStart());

void app.whenReady().then(() => {
  // A packaged app takes its icon from the bundle. `electron .` would show the Electron icon instead.
  if (!app.isPackaged) {
    app.dock?.setIcon(appFile("resources/icon.png"));
  }

  const defaultMenu = Menu.getApplicationMenu();

  // On macOS the first menu is the app menu. The update check goes under About. The page checks the app and the server, and the sidebar shows what it finds.
  if (process.platform === "darwin") {
    const checkItem = new MenuItem({
      label: "Check for Updates…",
      click: () => window?.webContents.send("app:check-for-updates-requested"),
    });
    defaultMenu?.items[0]?.submenu?.insert(1, checkItem);
  }

  const menu = Menu.buildFromTemplate([
    ...(defaultMenu?.items ?? []),
    {
      label: "Server",
      submenu: [
        {
          label: "Add Server…",
          click: () => window?.webContents.send("app:add-server-requested"),
        },
        {
          id: RUN_ON_THIS_MACHINE_ITEM,
          label: "Run Bots on This Machine…",
          // The page knows its servers, so it asks with them. The setup page has none to add.
          click: () => {
            if (isServerPage(window?.webContents.getURL())) {
              window?.webContents.send("app:run-on-this-machine-requested");

              return;
            }

            void runOnThisMachine([]);
          },
        },
      ],
    },
  ]);
  Menu.setApplicationMenu(menu);
  showRunOnThisMachineItem(readConfig()?.mode);

  createWindow();
  void startUpdates((state) => {
    if (window?.isDestroyed() === false) {
      window.webContents.send("app:update-changed", state);
    }
  });

  // On macOS the dock icon shows the hidden window again.
  app.on("activate", () => {
    if (window === undefined || window.isDestroyed()) {
      return createWindow();
    }

    window.show();
  });
});

// The app's own server exits before the app does, so the next start never finds it still shutting down.
app.on("before-quit", (event) => {
  quitting = true;

  if (serverStopped) {
    return;
  }

  event.preventDefault();
  void stopServerBeforeQuit().then(() => app.quit());
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
