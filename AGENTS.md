# AGENTS.md

clots is a Bun and Turborepo monorepo that runs Claude Code bots behind a web, desktop and mobile client. This file gives an agent the minimum to start. [Contributing](./docs/contributing.md) and [Architecture](./docs/architecture.md) hold the details.

## Layout

| Path | Contents |
| --- | --- |
| `apps/server` | The server and the `clots` CLI: Bun, Effect 4, Claude Agent SDK, SQLite |
| `apps/web` | The React client: Vite, TanStack Router, Tailwind, shadcn |
| `apps/desktop` | The Electron window around the web client |
| `apps/mobile` | The Expo app for iOS and Android |
| `apps/sidecar` | The Go proxy for remote access over Tailscale |
| `apps/relay` | The Cloudflare worker that sends push notifications |
| `apps/demo` | The Cloudflare worker with the demo server for app store reviews |
| `packages/contracts` | The Effect Schema types and the RPC group that server and clients share |
| `packages/client-runtime` | The connection and the client state |

## Commands

Run these from the repository root. Bun is the runtime and the package manager.

```shell
bun install
bun run dev         # server on 127.0.0.1:4587 and Vite on 127.0.0.1:5173, both with reload
bun run lint
bun run typecheck
bun run test
bun run build
```

These four checks are the quality gate. All four must pass before each commit that you push, to `main` or to a pull request. `bun run lint` also fails on a file that is not formatted, so format first: run `bun fmt .` inside each app or package that you changed, not in the root.

## Where a change goes

- A new field or RPC starts in `packages/contracts`, then the server handler, then `packages/client-runtime`.
- A database change is a new migration in `apps/server/src/persistence/Migrations.ts`. Never edit a released migration.
- Servers and clients update separately. Make a new contracts field optional, and let a client handle a server that does not have a new RPC yet.

## Conventions

- Use Effect 4 for services, errors, SQL and RPC.
- In `apps/web`, use shadcn components for each control, and add one with `bunx shadcn@latest add <name>`. Do not add raw `button` or `input` elements.
- Lint bans `useEffect`, `useLayoutEffect`, `useMemo`, `useCallback` and `memo` in `apps/web` and `apps/mobile`. Use `useMountEffect`, a store or a keyed component.
- Animate a change that shows, hides or moves content, and respect `prefers-reduced-motion`.
- Write comments that say why, with JSDoc above functions, types and module constants.
- Add a test with each behavior change that a test can prove.
- Do not add API key support. clots uses the Claude login only.
- Use Conventional Commits with the package name as the scope, such as `fix(web): ...`.

## Test against your own data

Bots are real Claude Code sessions on your subscription. Use a separate data directory while you develop, so that test bots stay away from your real ones:

```shell
CLOTS_HOME=/tmp/clots-dev bun run dev
```

`CLOTS_HOME` separates only the data. Test bots still use the Claude login and the connectors of the logged-in user, such as Gmail, Calendar and Slack. When you start a development or demo server:

- Never let a bot archive, delete, send or change anything through a connector of the logged-in user.
- Delete the rows of `schedules` in copied data before the server starts. Overdue routines run at once.
- For UI work, also set `HOME` to an empty directory, so that bots have no login and no connectors.
- Stop the server, by its process id, when you are done.

If a real server already runs on port 4587, do not stop it. Build the client and start a second server on another port:

```shell
bun run build
CLOTS_HOME=/tmp/clots-dev CLOTS_PORT=4599 CLOTS_TAILNET=off bun run start
```
