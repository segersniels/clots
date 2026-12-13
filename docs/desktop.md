# Desktop app

The Clots desktop app (`apps/desktop`) is a lightweight Electron wrapper around the web client served by your clots server. Because it loads the UI directly from the server, updating your server automatically updates the interface inside the app.

> [!NOTE]
> The desktop app is built for Apple Silicon Macs (`darwin-arm64`) and for Linux as an AppImage (`x64` and `arm64`). Official Mac releases are signed with an Apple Developer ID and notarized.

## Install

```shell
curl --proto '=https' --tlsv1.2 -fsSL https://raw.githubusercontent.com/segersniels/clots/main/scripts/install.sh | sh -s -- --app
```

This downloads the latest disk image, verifies its checksum, and copies `Clots.app` to `/Applications`.

To install manually, download [Clots.dmg](https://github.com/segersniels/clots/releases/latest/download/Clots.dmg) and drag **Clots** into **Applications**.

On Linux, download [Clots-x86_64.AppImage](https://github.com/segersniels/clots/releases/latest/download/Clots-x86_64.AppImage) (or [Clots-arm64.AppImage](https://github.com/segersniels/clots/releases/latest/download/Clots-arm64.AppImage)), make it executable with `chmod +x`, and open it. AppImages need FUSE 2: on Ubuntu 24.04, run `sudo apt install libfuse2t64`.

## First launch

When you first open Clots, it asks where your bots should run:

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/setup-choose-dark.png" />
  <img src="./assets/setup-choose-light.png" alt="The first start of the Clots app: choose Run bots on this machine or Connect to a server" width="70%" />
</picture>

- **Run bots on this machine**: The app checks that Claude Code is installed and logged in with a Claude subscription, installs the bundled `clots` server binary, downloads Chrome for the bots if needed, and starts the server locally—no Tailscale required. On a Mac, the server keeps running if you close the window, and stops when you quit the app (`⌘Q`) or your Mac sleeps. On Linux, closing the window quits the app and stops its server.

  If a clots server already runs on this machine, for example from `clots up`, the app uses that server and does not install or start its own. Quitting the app leaves that server running, and it keeps its own updates.

  Want to reach this local server from another computer (or the mobile app, coming soon)? Open the account menu at the bottom of the sidebar, choose **Preferences**, and turn on **Expose over Tailscale**. See [Remote access](./remote-access.md#turn-it-on-in-the-app).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/setup-local-dark.png" />
  <img src="./assets/setup-local-light.png" alt="The setup on this machine: Claude Code, the Claude login, the browser and the clots server are all checked and ready" width="70%" />
</picture>

  After the setup, the app offers to connect a server on another machine as well. Its bots show next to the bots on this machine.

- **Connect to a server**: Enter the Tailscale address that `clots up` printed on your server (for example `clots.your-tailnet.ts.net`). The app runs no server of its own, so this machine needs no Claude Code. See [Running a server](./install.md) to set up a remote server.

Add more servers at any time from the menu bar via **Server → Add Server…**. To run bots on this machine later, choose **Server → Run Bots on This Machine…**, or **Run bots on this device** in **Preferences**. Your servers stay in the list, and their bots work together with the bots on this machine. To start over, remove the server in **Preferences**, and the app asks again where your bots should run.

## Notifications

The desktop app sends macOS notifications when a bot finishes a reply or needs your attention (unless that conversation is currently focused). Toggle them on or off in **Preferences**, from the account menu at the bottom of the sidebar.

## Updates

The sidebar notifies you when new versions are available:

- **Server updates**: Click **Update** to update the clots server in place (works for both local and remote servers).
- **App updates**: The desktop app checks GitHub on launch and every 15 minutes. When a new version is out, click **Update** next to **Clots app** to download it in the background, then click **Restart** (or let it install automatically the next time you quit). When the app runs bots on this machine, updating the app also updates its bundled server on the next launch.

> [!NOTE]
> Self-built or ad-hoc signed apps cannot auto-update because macOS requires a Developer ID signature to replace an app in place. Those builds link to the GitHub release page instead—re-run the install command or replace the app from the new DMG.

## Run from source

```shell
bun run build:cli                     # required to run bots on this machine
bun run --cwd apps/desktop start
```

## Package for macOS

```shell
bun run --cwd apps/desktop package:mac
```

This builds the `clots` CLI, packages `apps/desktop/release/Clots.dmg` for your Mac's architecture with an ad-hoc signature (no Apple Developer account needed), and opens the DMG.

## Package for Linux

```shell
bun run --cwd apps/desktop package:linux
```

This builds the `clots` CLI and packages `apps/desktop/release/Clots-<arch>.AppImage` for your machine's architecture.

## Security notes

- Your server choice and address are stored in Electron's user data directory (`config.json`).
- The app window only renders its own setup screen and your configured clots server; external links open in your default browser.
- Only the built-in setup screen can invoke local Mac commands via Electron IPC—the web client served by a clots server has no access to local machine commands.
- The app appends `clots-desktop/<mac|other>/<version>` to its user agent so the web client can adjust window chrome padding on macOS and offer a newer app.
