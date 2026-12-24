# Running a server

The clots server runs on Linux (`x64` and `arm64`) and macOS (Apple Silicon): a home server, a Mac that stays on, or a VPS.

> [!TIP]
> If you just want to run clots on your own Mac, install the [Clots desktop app](./desktop.md) instead. It bundles the `clots` command and manages the local server for you. Use this page to set up a standalone server or use the CLI directly.

## Requirements

- **[Claude Code](https://code.claude.com/docs/en/setup)**: every bot is a Claude Code session.
- **A Claude subscription**: Pro, Max, Team, or Enterprise. clots uses your Claude login only, no API keys.

That is all. The `clots` binary needs no Bun or Node, and it downloads a browser for your bots if the machine has no Chrome or Chromium.

> [!NOTE]
> **Linux on ARM (`arm64`)**: install Chromium yourself, for example with `sudo apt install chromium`. clots cannot download a browser there, because Chrome for Testing has no Linux ARM build.

## 1. Log in to Claude

Run this once on the machine that will host the server:

```shell
claude auth login
```

clots never reads, stores, or forwards your Claude tokens. It launches the `claude` binary you installed, which uses its own login.

## 2. Install the `clots` CLI

```shell
curl --proto '=https' --tlsv1.2 -fsSL https://raw.githubusercontent.com/segersniels/clots/main/scripts/install.sh | sh
```

The installer downloads the [latest release](https://github.com/segersniels/clots/releases/latest) for your platform (`clots-linux-x64`, `clots-linux-arm64`, or `clots-darwin-arm64`), verifies its SHA-256 checksum against `checksums.txt`, and runs `clots install`.

- To pin a specific version, pass `CLOTS_VERSION`:
  ```shell
  curl --proto '=https' --tlsv1.2 -fsSL https://raw.githubusercontent.com/segersniels/clots/main/scripts/install.sh | CLOTS_VERSION=0.7.3 sh
  ```
- `clots install` copies the bundle to `~/.local/share/clots` and symlinks `~/.local/bin/clots`—no root required. If `~/.local/bin` isn't on your `PATH`, the command prints instructions to add it.

To install manually without the script, download and extract the archive for your platform and run `clots install`:

```shell
curl -fsSL https://github.com/segersniels/clots/releases/latest/download/clots-linux-x64.tar.gz | tar -xz
clots-linux-x64/clots install
```

### Build from source

Building needs [Bun](https://bun.sh) 1.4+ and [Go](https://go.dev/dl/) 1.27+. To run the server from a git checkout without building, you also need Node.js on `PATH` for the bots' browser tool.

```shell
git clone https://github.com/segersniels/clots.git
cd clots
bun install
bun run build:cli
dist/clots-$(uname -s | tr A-Z a-z)-$(uname -m | sed 's/x86_64/x64/;s/aarch64/arm64/')/clots install
```

`bun run build:cli` builds the web client, the Tailscale sidecar, and a self-contained `clots` binary in `dist/clots-<platform>/`.

## 3. Start the server

### Run as a background service (recommended)

```shell
clots up
```

`clots up` handles the full server setup:

1. Verifies your Claude subscription login (and runs `claude auth login` if needed).
2. Sets up a browser for your bots—using system Chrome/Chromium if present, or downloading Chrome for Testing into `~/.clots/tools`. On Linux it also checks for required libraries, fonts, and AppArmor sandbox rules, printing the exact root commands if anything is missing.
3. Installs and starts the background service:
   - **Linux**: systemd user unit at `~/.config/systemd/user/clots.service` (and runs `loginctl enable-linger` so it stays running after logout).
   - **macOS**: launchd agent at `~/Library/LaunchAgents/foo.clots.server.plist`.
4. Prints a Tailscale sign-in link (with a QR code) and waits for you to approve the `clots` node.
5. Prints your private tailnet URL to enter in the Clots desktop app.

To run a local-only server without Tailscale:

```shell
clots up --local
```

This skips the Tailscale steps and turns off remote access if it was previously enabled. You can always enable Tailscale later from **Preferences** in the Mac app (see [Remote access](./remote-access.md#turn-it-on-in-the-app)) or by running `clots up` again.

### Run in the foreground

```shell
clots serve
```

The server binds to `http://127.0.0.1:4587` (loopback only). Other devices connect through the Tailscale sidecar; see [Remote access with Tailscale](./remote-access.md).

## CLI reference

| Command | Description |
| --- | --- |
| `clots up` | Set up and start the background service and join your tailnet |
| `clots up --local` | Start the background service on loopback only (no Tailscale) |
| `clots status` | Show Claude login, background service, local server, and tailnet status |
| `clots stop` | Stop the background service (stays installed for next boot or `clots up`) |
| `clots stop --force` | Stop and remove the systemd unit or launchd agent |
| `clots update` | Download the latest GitHub release, install it, and restart the service |
| `clots browser` | Check host browser requirements and download Chrome for Testing if needed |
| `clots serve` | Run the server in the foreground |
| `clots install` | Install a downloaded or locally built bundle to `~/.local/share/clots` |
| `clots version` | Print the installed version (also `clots --version`) |

## Updating

The app asks the server for a new release every 15 minutes. When an update is available, the sidebar shows **Update available**—click it and choose **Update** to download, install, and restart automatically. A bot that was working continues after the restart, and a bot that waited for background work, such as a check, hears that it stopped. The thread then shows **Continued after a server restart**. Idle bots stay idle.

From the terminal:

```shell
clots update
```

Self-updates work for installed `clots` binaries running as a background service. If you built from source, pull and rebuild:

```shell
git pull
bun install
bun run build:cli
dist/clots-<platform>/clots install
clots up    # restarts the service with the new build
```

## Uninstalling

Stop and remove the background service:

```shell
clots stop --force
```

Your bots and data remain in `~/.clots` unless you delete that directory. To remove the CLI itself, delete `~/.local/share/clots` and `~/.local/bin/clots`.
