/** The result of one first-run check of the desktop app. `detail` describes what the check found. */
export type SetupCheck =
  { readonly status: "ok"; readonly detail: string } | { readonly status: "missing" };

/** The checks that a local clots server needs before it can start. */
export interface SetupChecks {
  /** Claude Code is installed. */
  readonly claude: SetupCheck;
  /** Claude Code has a subscription login. */
  readonly login: SetupCheck;
  /** A clots server answers on this machine. */
  readonly server: SetupCheck;
}

/** The steps that the desktop app takes to start a local server, in order. */
export type InstallStep = "install" | "browser" | "start" | "health";

export type InstallResult =
  { readonly ok: true } | { readonly ok: false; readonly message: string; readonly log: string };

/** The answer to a connection attempt. `code` is the network error, such as `net::ERR_NAME_NOT_RESOLVED`. */
export type ConnectResult = { readonly ok: true } | { readonly ok: false; readonly code: string };

/** The calls that the desktop app gives its setup page. The web client itself gets none. */
export interface DesktopBridge {
  checks(): Promise<SetupChecks>;
  /** Runs `claude auth login`, which opens the browser. Resolves when the login ends or is canceled. */
  loginClaude(): Promise<void>;
  cancelLogin(): Promise<void>;
  /** Installs and starts the local server. Reports each step as it starts. */
  installServer(onStep: (step: InstallStep) => void): Promise<InstallResult>;
  /** Opens the app's own server. `addServers` are servers on other machines that the page then adds to its list. */
  openLocal(addServers?: ReadonlyArray<string>): Promise<void>;
  /** Leaves a later setup and opens what the app had before, such as the server of another machine. */
  openStart(): Promise<void>;
  /**
   * Tries a server on another machine. On success, a `local` app opens its own server with that
   * server added, and a `remote` app opens that server alone.
   */
  connect(address: string, mode: "local" | "remote"): Promise<ConnectResult>;
}

/**
 * Where the Clots app is with its own update. `off` means that the app cannot update itself: it runs
 * from source, or it has no Developer ID signature, which macOS needs to replace the app.
 */
export type AppUpdateState =
  | { readonly status: "off" }
  | { readonly status: "current" }
  | { readonly status: "available"; readonly version: string }
  | { readonly status: "downloading"; readonly version: string; readonly percent: number }
  | { readonly status: "ready"; readonly version: string }
  | { readonly status: "failed"; readonly version: string; readonly message: string };

/**
 * The text of a voice recording, or why the Mac did not make one. `unsupported-locale` means that
 * Apple has no speech model for the languages of this Mac.
 */
export type TranscriptionResult =
  | { readonly ok: true; readonly text: string }
  | { readonly ok: false; readonly code: "unavailable" | "unsupported-locale" | "failed" };

/**
 * The calls of the Clots app that every page may make, also the web client of a remote server.
 * They only touch the app's own window and its signed update, so they need no guard.
 */
export interface DesktopAppBridge {
  /** Brings the app's window to the front, for example after a click on a notification. */
  revealWindow(): Promise<void>;
  /** Reads the update state now. An app from before the updater has none of the update calls. */
  updateState?(): Promise<AppUpdateState>;
  /** Calls `onState` on each change of the update state. Returns the call that stops it. */
  onUpdateState?(onState: (state: AppUpdateState) => void): () => void;
  /** Asks GitHub for a new version now and returns the state that the check leaves. */
  checkForUpdates?(): Promise<AppUpdateState>;
  /** Calls `onCheck` when the operator picks Check for Updates in the app menu. Returns the call that stops it. */
  onCheckForUpdates?(onCheck: () => void): () => void;
  /** Downloads the new version in the background. */
  downloadUpdate?(): Promise<void>;
  /** Quits the app, replaces it with the downloaded version, and opens it again. */
  installUpdate?(): Promise<void>;
  /** Shows the number of unread bots on the app icon. Zero removes the badge. An older app has no badge. */
  setBadgeCount?(count: number): Promise<void>;
  /** Reads where the operator chose to run clots at the first start: on this machine, or on another machine. An older app has no answer. */
  serverMode?(): Promise<"local" | "remote" | undefined>;
  /** Checks whether macOS blocks the app's notifications in System Settings. Other systems never do. An older app has no answer. */
  notificationsBlocked?(): Promise<boolean>;
  /** Opens the app's page in the notification settings of macOS. */
  openNotificationSettings?(): Promise<void>;
  /** Follows Server → Add Server… in the app menu. Returns a function that stops following. */
  onAddServer?(onAdd: () => void): () => void;
  /**
   * Shows the checklist that sets up a server on this machine, for an app that runs with a server of
   * another machine only. When the server runs, the app opens it with `servers`, the servers of the
   * page, added.
   */
  runOnThisMachine?(servers: ReadonlyArray<string>): Promise<void>;
  /** Follows Server → Run Bots on This Machine… in the app menu. Returns a function that stops following. */
  onRunOnThisMachine?(onRun: () => void): () => void;
  /** Forgets the server of another machine that an app without its own server shows, and asks again where the bots run. */
  forgetServer?(): Promise<void>;
  /** Checks whether this Mac turns speech into text: the Mac app on macOS 26 or later. Other apps have no answer. */
  speechAvailable?(): Promise<boolean>;
  /** Gets the speech model ready while the operator speaks. The first time, macOS downloads it. */
  prepareSpeech?(): Promise<void>;
  /** Turns a recording into text on this Mac. `pcm` holds 16 kHz mono samples. */
  transcribe?(pcm: Float32Array): Promise<TranscriptionResult>;
}
