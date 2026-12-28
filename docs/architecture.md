# Architecture

clots is a Bun and Turborepo monorepo built with [Effect](https://effect.website) 4 end-to-end across RPC, SQL, HTTP, and WebSockets.

## Monorepo layout

```text
apps/
  server/          Bun + Effect + Claude Agent SDK + SQLite, and the `clots` CLI
  web/             React client (Vite, TanStack Router, Tailwind, shadcn)
  desktop/         Electron window around the web client, with its own first-run setup UI
  mobile/          Expo (React Native) app for iOS and Android
  sidecar/         Go tsnet reverse proxy for Tailscale remote access
  relay/           Cloudflare Worker that forwards mobile push notifications to Expo
  demo/            Cloudflare Worker with a scripted demo server for app store reviews
  website/         Marketing site (clots.app) and llms.txt
packages/
  contracts/       Shared Effect Schema domain types and the RPC group
  client-runtime/  WebSocket connection, stream resume, and reactive client stores
  character/       Clot character shapes, colors, and rendering
  oxlint/          Workspace-specific lint rules
spikes/            End-to-end scripts
```

## Data flow

```text
client ──WebSocket /rpc──────────────────▶ server ──Agent SDK──▶ claude (one process per active bot)
client ──WebSocket /browser/<bot>────────▶ server ──▶ agent-browser stream for that bot
client ──HTTP /attachments/<bot>/<file>──▶ server ──▶ bot's attachments/ folder
client ──HTTP /files/<bot>?path=...──────▶ server ──▶ files referenced in a bot's reply
device ──HTTPS on Tailscale──────────────▶ sidecar ──▶ server on 127.0.0.1
server ──HTTPS───────────────────────────▶ push relay (apps/relay) ──▶ Expo push service ──▶ phone
```

## Contracts (`packages/contracts`)

`packages/contracts` defines the shared Effect Schema types (`Bot`, `Message`, `Schedule`, `ThreadEvent`, `Project`, `BotSkill`, etc.) and a single RPC group, `ClotsRpcs`. Both the server and every client import these definitions directly, so payload changes are type-checked across the boundary.

Because servers and clients can update independently, new fields are added as optional and clients tolerate servers that do not yet implement a newer RPC.

## Server (`apps/server`)

- **Persistence** (`persistence/`, `bots/BotRepository.ts`, `schedules/ScheduleRepository.ts`, `projects/ProjectRepository.ts`, `push/PushDevices.ts`): SQLite via `@effect/sql-sqlite-bun` with the Effect migrator. Tables: `bots`, `threads`, `messages`, `message_search` (FTS5 full-text index), `schedules`, `projects`, `settings`, and `push_devices`.
- **Bot sessions** (`bots/BotSessions.ts`): Maintains one long-lived Agent SDK `query()` per active bot, fed by a streaming input queue so follow-up messages can steer an active turn. Sessions start lazily on the first message, store their `sdk_session_id` in `threads`, and resume across restarts (including reattaching to in-flight Claude sessions via PID and transcript sync). `threads.unfinished_work` holds the running turn, background work and scheduled wake-ups of a bot, so the next server can prompt it to continue. After three restarts in a row during the same work, the bot waits for the operator instead. Active subagents and background shell commands are tracked in live thread state.
- **Approvals**: Sessions run in `auto` permission mode. When Claude Code's classifier cannot decide on a tool call, the SDK's `canUseTool` callback publishes a pending approval to the thread's live state and waits for the operator's decision.
- **In-process `clots` MCP tools** (`bots/BotSessions.ts`): Every session receives a local MCP server exposing:
  - Browser interaction: `request_handoff` (pause for manual browser takeover), `request_credentials` (ask the operator to type a login in the chat) and `request_login` (ask to copy another bot's site login).
  - Teamwork: `list_bots`, `read_bot_thread` and `send_bot_message` (scoped to the bot's project, or all projects for a Personal bot), and, always scoped to its own project, `create_bot` (a lasting teammate, only when the operator asks), `clone_bot`, `delete_bot` (clones only).
  - Self-management: `update_bot`, `save_bot_skill`, `create_routine`, `list_routines`, `update_routine`, `delete_routine`.
- **Bot skills** (`bots/BotPlugin.ts`): Stores a bot's private skills as a local Claude Code plugin in `~/.clots/bots/<bot id>/plugin/skills/<name>/SKILL.md` so only that bot (and its clones) loads them.
- **Scheduler** (`schedules/Scheduler.ts`): Polls every 15 seconds for due routines and dispatches them either into the bot's main thread or into a dedicated routine clone.
- **Password card** (`browser/Credentials.ts`): The bot points to the inputs of a login form, and the operator types the values in the chat. The server fills them in over its own DevTools connection, only on the host that the card showed, and submits the form. During the fill, the bot's `agent-browser` commands wait and its recordings and request log end. The bot continues when no field holds the password or the code. This protects against a leak through the bot's normal tools. A bot runs as the same user as the server, so a bot that goes looking, such as with its own script on the DevTools port, can still read the page during the fill.
- **Browser** (`browser/`): Each bot gets its own `agent-browser` session, persistent Chrome profile, and stream port via environment variables. `BotChrome.ts` launches headless Chrome without the automation flag so sites see a normal browser, invoked via the `bin/agent-browser` wrapper on the bot's `PATH`. System Chrome/Chromium is preferred; otherwise clots downloads Chrome for Testing into `~/.clots/tools` (`BrowserInstall.ts`). `BrowserProxy.ts` relays the browser stream WebSocket since `agent-browser` only accepts loopback connections, and `Logins.ts` handles domain-scoped cookie/storage sharing between bots.
- **Push notifications** (`push/PushNotifications.ts`): Sends notifications through `apps/relay` (`https://push.clots.app`) to registered Expo push tokens when a bot finishes or needs attention (a muted bot: only when it needs attention), suppressing pushes if the operator is actively viewing that conversation.
- **Claude environment** (`bots/ClaudeEnvironment.ts`): Strips API credentials and parent Claude Code session variables before spawning `claude`, and sets `CLAUDE_CODE_ENTRYPOINT=clots`.

## Thread streams and resume

Clients subscribe with `SubscribeThread({ botId, afterSequence })`. The server:

1. Subscribes to live events for the bot.
2. Replays stored messages with `sequence > afterSequence` (or the latest page when `afterSequence` is `0`; older history is paged via `GetMessages`).
3. Emits the current `Live` state (status, running tool steps, pending approvals, handoff, login request, and background tasks).
4. Streams new `Message` (durable, sequenced) and `Live` (ephemeral) events.

Stored messages form the durable log while live state stays in memory. After a disconnect, the client resubscribes from its last sequence and receives only what it missed.

## Client runtime (`packages/client-runtime`)

`packages/client-runtime` owns the WebSocket connection, reconnection/resume logic, shared formatting/templates, and reactive state. It relies only on the standard global `WebSocket`, allowing the web client and mobile app to share the same runtime.

- `makeClotsClient(origin)` returns stores (`bots`, `projects`, `thread(botId)`, `schedules(botId)`, `skills(botId)`, `botSkills(botId)`, `remoteAccess`, `connection`) and RPC command helpers.
- Each store exposes `get()` and `subscribe()`, plugging directly into React's `useSyncExternalStore`.
- Stores open their underlying server stream only while at least one view subscribes, retaining cached state and resume cursors when unsubscribed.
- `applyThreadEvent` is the pure reducer for thread events.

## Clients

- **Web client (`apps/web`)**: Vite + TanStack Router (file-based routes) + Tailwind CSS + [shadcn](https://ui.shadcn.com) (Base UI) components in `src/components/ui`. The chat composer uses [TipTap](https://tiptap.dev) for inline skill and bot-mention chips. Theme tokens live in `src/styles.css`.
- **Desktop app (`apps/desktop`)**: Electron shell that loads either the local/remote web client or its bundled setup page (`apps/web/setup.html`).
- **Mobile app (`apps/mobile`)**: Expo / React Native app with Expo Router, NativeWind, Skia-rendered clot characters, native markdown rendering, file/image attachments, and Expo push notifications.
