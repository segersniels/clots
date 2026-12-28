<p align="center">
  <img src="./apps/desktop/resources/icon.png" width="96" height="96" alt="The clots app icon" />
</p>

<h1 align="center">clots</h1>

<p align="center">Grok Bot for Claude Code: always-on Claude bots on your own machine.</p>

<p align="center"><a href="https://www.clots.app">clots.app</a></p>

<p align="center">
  <picture>
    <img src="./docs/assets/intro-light.png" alt="The clots app: bots grouped by project in the sidebar, each with a small clot character showing its status, and a new bot named Reviewer ready for instructions" width="100%" />
  </picture>
</p>

clots runs always-on Claude bots on hardware you control. Each bot has its own instructions, memory, skills, browser, and scheduled routines, and keeps working while you are away. Talk to your bots from the Mac app, a web browser, or your phone over your Tailscale network.

Every bot is a real [Claude Code](https://code.claude.com/docs/en/overview) session running through the Claude Agent SDK with your Claude subscription login. clots has no hosted bot service, no accounts, and no API key support.

---

## Quickstart

You need [Claude Code](https://code.claude.com/docs/en/setup) logged in to a Claude subscription (Pro, Max, Team, or Enterprise).

### 1. Install the Mac app

On an Apple Silicon Mac:

```shell
curl --proto '=https' --tlsv1.2 -fsSL https://raw.githubusercontent.com/segersniels/clots/main/scripts/install.sh | sh -s -- --app
```

Open Clots and choose **On this machine**. The app checks your Claude login, sets up a browser for your bots, and starts the local server automatically. See the [desktop app guide](./docs/desktop.md) for details.

### 2. Optional: run an always-on server

Bots running on your Mac pause when your Mac sleeps or when you quit the app. To keep them working around the clock, run the clots server on a Linux or macOS machine that stays on (a home server, Mac mini, or VPS) and connect to it over Tailscale from the Mac app, a browser, or your phone.

On that machine:

```shell
curl --proto '=https' --tlsv1.2 -fsSL https://raw.githubusercontent.com/segersniels/clots/main/scripts/install.sh | sh
clots up
```

`clots up` prints a Tailscale sign-in link, followed by your server's private tailnet URL. In the Clots app, choose **On another machine** and paste that address. See [Remote access with Tailscale](./docs/remote-access.md) and [Running a server](./docs/install.md) for the full setup.

clots checks for new releases automatically and lets you update the server with one click from the sidebar.

## What a bot can do

Each bot has a name, a clot character (it breathes when idle, rolls a droplet while working, and hops when it needs you), instructions, a Claude model, and its own working directory. It keeps one continuous conversation that survives restarts, and stores durable memory in files on disk.

- **Templates & skills**: Start from a ready-made template or create a bot from scratch. Give each bot its own custom skills alongside your Claude Code skills, MCP servers, and connectors.
- **Routines**: Schedule recurring prompts (for example, "Morning briefing" every day at 9:00), either in the bot's main thread or in a dedicated clone thread.
- **Approvals**: Bots run in Claude Code's `auto` permission mode and ask you in chat before running anything the classifier isn't sure about.
- **Live browser**: Every bot has its own Chrome profile with persistent logins. Watch its screen live, take over for logins or captchas, or share a site login from another bot in the same project.
- **Teamwork**: Bots in the same project can message each other, read each other's threads, and spin up clones to split work in parallel. A personal bot can read and message the bots of every project.
- **Notifications & search**: Get desktop or mobile notifications when a bot replies or needs you, and search across all bots and message history with `⌘K` / `Ctrl+K`.

## Documentation

- [**Getting started**](./docs/getting-started.md) — creating bots, projects, skills, routines, browser take-over, and shortcuts
- [**Desktop app**](./docs/desktop.md) — installing the Mac app, first-run setup, and updates
- [**Running a server**](./docs/install.md) — a server on Linux or another Mac, CLI commands, background service, and building from source
- [**Remote access with Tailscale**](./docs/remote-access.md) — connecting from other devices over your private tailnet
- [**How to keep Claude Code running 24/7**](./docs/keep-claude-code-running.md) — tmux, background sessions, cron, cloud scheduled tasks, and clots compared
- [**Configuration**](./docs/config.md) — environment variables, data directory layout, and permissions
- [**Architecture**](./docs/architecture.md) — how the server, sidecar, clients, and push relay fit together
- [**Contributing**](./docs/contributing.md) — local development, checks, conventions, and releases

<p align="center"><a href="https://www.opensourcealternatives.to"><img src="https://www.opensourcealternatives.to/badge-osa.svg" alt="As seen on Open Source Alternatives" height="16"></a></p>
