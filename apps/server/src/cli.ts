#!/usr/bin/env bun
import { BunRuntime } from "@effect/platform-bun";
import { Effect, Layer } from "effect";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { renderUnicodeCompact } from "uqr";

import { runAgentBrowserCommand } from "./browser/BotChrome.ts";
import { browserExecutable, ensureBrowser } from "./browser/BrowserEnvironment.ts";
import { browserHostProblems } from "./browser/BrowserInstall.ts";
import { makeClaudeEnvironment } from "./bots/ClaudeEnvironment.ts";
import { runsInstalled, runtimePaths } from "./paths.ts";
import { ServerLayer } from "./server.ts";
import { installBundle } from "./service/Install.ts";
import {
  installService,
  removeService,
  restartService,
  serviceIsRunning,
  stopService,
} from "./service/Service.ts";
import { availableServerUpdate, installRelease } from "./service/Update.ts";
import { CLOTS_VERSION } from "./version.ts";
import {
  readSidecarStatus,
  resetSidecarState,
  sidecarIsBuilt,
  writeRemoteAccessChoice,
} from "./sidecar/Sidecar.ts";

const HOME = process.env.CLOTS_HOME ?? join(homedir(), ".clots");
const PORT = Number(process.env.CLOTS_PORT ?? 4587);

/** The wait for the sidecar after the service starts, and for the operator's Tailscale login. */
const TAILNET_TIMEOUT_MS = 10 * 60_000;

const printWithQr = (label: string, url: string) => {
  console.log(`\n${label}\n  ${url}\n`);
  console.log(renderUnicodeCompact(url, { border: 2 }));
};

interface ClaudeLogin {
  readonly loggedIn: boolean;
  readonly authMethod?: string;
  readonly subscriptionType?: string;
}

/** Asks Claude Code for its login. clots never reads the tokens itself. */
const readClaudeLogin = (): ClaudeLogin => {
  const result = Bun.spawnSync(["claude", "auth", "status"], {
    env: makeClaudeEnvironment(process.env),
  });

  try {
    return JSON.parse(result.stdout.toString());
  } catch {
    return { loggedIn: false };
  }
};

/** Makes sure that the host has a Claude subscription login. Starts `claude auth login` if not. */
const ensureClaudeLogin = (): boolean => {
  if (Bun.which("claude") === null) {
    console.log("✗ Claude Code is not installed. See https://code.claude.com/docs/en/setup");

    return false;
  }

  let login = readClaudeLogin();

  if (!login.loggedIn) {
    console.log("Claude is not logged in. Starting `claude auth login`…");
    Bun.spawnSync(["claude", "auth", "login"], {
      env: makeClaudeEnvironment(process.env),
      stdio: ["inherit", "inherit", "inherit"],
    });
    login = readClaudeLogin();
  }

  // clots supports the subscription login only.
  if (!login.loggedIn || login.authMethod !== "claude.ai") {
    console.log(
      "✗ Claude has no subscription login. Run `claude auth login` and choose your Claude account.",
    );

    return false;
  }

  console.log(`✓ Claude login (${login.subscriptionType ?? "subscription"})`);

  return true;
};

/**
 * Gives the bots a Chrome: the host's own, or a Chrome for Testing that clots downloads. Prints
 * what the host must still fix with root. A failed download does not stop `clots up`, because the
 * server tries again when it starts.
 */
const setUpBrowser = async () => {
  if (browserExecutable() === undefined) {
    console.log("Downloading Chrome for the bots…");
    await Effect.runPromise(ensureBrowser);
  }

  const executable = browserExecutable();

  // Chrome for Testing has no build for Linux on ARM, so only a system Chromium works there.
  if (executable === undefined && process.platform === "linux" && process.arch === "arm64") {
    console.log(
      "! Chrome has no download for Linux on ARM. Install Chromium with your package manager, for example:\n  sudo apt install chromium",
    );

    return;
  }

  if (executable === undefined) {
    console.log("! Chrome for the bots did not download. The server tries again when it starts.");

    return;
  }

  const problems = browserHostProblems(executable);
  if (problems.length === 0) {
    console.log("✓ Browser for the bots");

    return;
  }

  for (const { problem, fix } of problems) {
    console.log(`! ${problem} To fix it, run:\n  ${fix}`);
  }
};

/**
 * Starts the background service. A local start needs no Tailscale login: the server stays off the
 * tailnet until the operator turns remote access on in the app.
 */
const up = async (local: boolean) => {
  if (!ensureClaudeLogin()) {
    process.exit(1);
  }

  if (!existsSync(runtimePaths.webRoot) || (!local && !sidecarIsBuilt())) {
    console.log(
      "✗ The web client or the sidecar is not built. Run `bun run build` in the clots checkout.",
    );
    process.exit(1);
  }

  await setUpBrowser();

  // The service keeps this variable, and the server reads it when it starts.
  if (local) {
    process.env.CLOTS_TAILNET = "off";

    // A choice from the app wins over the variable, so a local start replaces it.
    writeRemoteAccessChoice(HOME, false);
  } else {
    delete process.env.CLOTS_TAILNET;

    // A choice from the app wins over the variable, so a start with the tailnet replaces it.
    writeRemoteAccessChoice(HOME, true);
  }

  installService();
  console.log(
    `✓ Background service ${serviceIsRunning() ? "runs" : "is installed, but it does not run yet"}`,
  );
  console.log(`✓ Local address: http://127.0.0.1:${PORT}`);

  if (local) {
    return;
  }

  let shownAuthUrl: string | undefined;
  let toldAboutApproval = false;
  let toldAboutHttps = false;
  let toldAboutProvisioning = false;
  const deadline = Date.now() + TAILNET_TIMEOUT_MS;

  while (Date.now() < deadline) {
    const status = readSidecarStatus(HOME);

    if (status?.state === "ready" && status.url !== undefined) {
      printWithQr("✓ clots is on your tailnet. Open this address on your phone:", status.url);

      return;
    }

    if (status?.state === "needs_login" && status.needsApproval === true && !toldAboutApproval) {
      toldAboutApproval = true;
      console.log(
        "\nApprove this device in your Tailscale admin console: https://login.tailscale.com/admin/machines",
      );
    }

    if (
      status?.state === "needs_login" &&
      status.authUrl !== undefined &&
      status.authUrl !== shownAuthUrl
    ) {
      shownAuthUrl = status.authUrl;
      printWithQr("Log in to Tailscale to add clots to your tailnet:", status.authUrl);
    }

    if (status?.state === "needs_https" && !toldAboutHttps) {
      toldAboutHttps = true;
      console.log(
        status.needsMagicDns === true
          ? "\nEnable MagicDNS and HTTPS certificates for your tailnet: https://login.tailscale.com/admin/dns"
          : "\nEnable HTTPS certificates for your tailnet: https://login.tailscale.com/admin/dns",
      );
    }

    if (
      status?.state === "starting" &&
      status.provisioningHttps === true &&
      !toldAboutProvisioning
    ) {
      toldAboutProvisioning = true;
      console.log("Setting up HTTPS certificate for your tailnet…");
    }

    await Bun.sleep(1000);
  }

  console.log("✗ clots did not reach the tailnet in time. Run `clots status` to see the state.");
  process.exit(1);
};

const status = async () => {
  const login = readClaudeLogin();
  const running = serviceIsRunning();
  const reachable = await fetch(`http://127.0.0.1:${PORT}/`).then(
    () => true,
    () => false,
  );
  const sidecar = running || reachable ? readSidecarStatus(HOME) : undefined;

  console.log(
    `Claude login:  ${login.loggedIn ? `yes (${login.subscriptionType ?? login.authMethod})` : "no"}`,
  );
  console.log(`Service:       ${running ? "running" : "not running"}`);
  console.log(`Local server:  ${reachable ? `http://127.0.0.1:${PORT}` : "not reachable"}`);
  console.log(
    `Tailnet:       ${sidecar?.url ?? sidecar?.state ?? (running || reachable ? "sidecar has not started" : "stopped")}`,
  );
};

/** Resets the Tailscale sidecar state so the next start enrolls a fresh node. */
const resetTailscale = () => {
  if (serviceIsRunning()) {
    stopService();
  }

  resetSidecarState(HOME);
  console.log("✓ Tailscale state cleared. Run `clots up` to sign in again.");
};

const stop = (remove: boolean) => {
  if (remove) {
    removeService();
  } else {
    stopService();
  }

  if (serviceIsRunning()) {
    console.log("✗ The background service still runs.");
    process.exit(1);
  }

  console.log(
    `✓ Background service ${remove ? "removed" : "stopped"}. Run \`clots up\` to start it again.`,
  );
};

/** Copies this build to the install folder, so the `clots` command works from any directory. */
const install = () => {
  if (!runsInstalled) {
    console.log(
      "✗ Install a built binary: run `bun run build:cli`, then `dist/<platform>/clots install`.",
    );
    process.exit(1);
  }

  const { command, onPath } = installBundle();
  console.log(`✓ Installed ${command}`);

  if (!onPath) {
    console.log(`  Add ${dirname(command)} to your PATH to run \`clots\` from any directory.`);
  }

  // The service still runs the binary that the new folder replaced.
  if (serviceIsRunning()) {
    console.log("  Run `clots up` to restart the background service with this version.");
  } else {
    console.log("  Run `clots up` to start the background service.");
  }
};

/** Installs the latest release over this installation and restarts the background service with it. */
const update = async () => {
  try {
    const release = await availableServerUpdate();
    console.log(`Updating clots ${CLOTS_VERSION} to ${release.version}…`);
    await installRelease(release);
    restartService();
    console.log(`✓ clots ${release.version} runs.`);
  } catch (error) {
    console.log(`✗ ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
};

const command = process.argv[2];

if (command === "serve") {
  BunRuntime.runMain(Layer.launch(ServerLayer));
} else if (command === "up") {
  await up(process.argv.includes("--local"));
} else if (command === "install") {
  install();
} else if (command === "browser") {
  await setUpBrowser();
} else if (command === "agent-browser") {
  // The installed `bin/agent-browser` wrapper calls this, so a bot's browser needs no Bun.
  process.exit(await runAgentBrowserCommand(process.argv.slice(3)));
} else if (command === "stop") {
  stop(process.argv.includes("--force"));
} else if (command === "update") {
  await update();
} else if (command === "version" || command === "--version") {
  console.log(CLOTS_VERSION);
} else if (command === "status") {
  await status();
} else if (command === "tailscale" && process.argv[3] === "reset") {
  resetTailscale();
} else {
  console.log(
    [
      "Usage: clots <command>",
      "",
      "  install          Copy this build to ~/.local/share/clots and add the `clots` command",
      "  up               Check the Claude login, install the background service, join the tailnet",
      "                   With --local, the server stays on this machine and needs no Tailscale",
      "  browser          Download Chrome for the bots when the host has none, and check the host",
      "  stop             Stop the background service. With --force, also remove it",
      "  status           Show the state of the service and the tailnet",
      "  tailscale reset  Clear the Tailscale node state so the next start enrolls fresh",
      "  update           Install the latest release and restart the background service",
      "  version          Print the version of clots",
      "  serve            Run the server in the foreground",
    ].join("\n"),
  );
  process.exit(command === undefined ? 0 : 1);
}
