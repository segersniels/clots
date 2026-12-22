# Contributing

Thanks for your interest in contributing to clots! This guide covers local development, required checks, coding conventions, and releases.

## Issues

[Open an issue](https://github.com/segersniels/clots/issues/new/choose) to report a bug or propose a feature. For bug reports, include the output of `clots --version` and steps to reproduce. For large changes, open an issue first to align on the design.

## Setup

Install the prerequisites from [Build from source](./install.md#build-from-source) and log in to Claude (`claude auth login`). Then:

```shell
git clone https://github.com/segersniels/clots.git
cd clots
bun install
```

## Running locally

From the repository root:

```shell
bun run dev
```

This starts both processes with live reload:

- **Server**: `http://127.0.0.1:4587`
- **Vite dev server**: `http://127.0.0.1:5173` — open this URL while developing. Vite proxies `/rpc`, `/browser`, `/attachments`, and `/files` to the server.

In dev mode, the Tailscale sidecar forwards to Vite as well, so remote devices and the desktop app also get hot reload. Note that `http://127.0.0.1:4587` serves the last static build in `apps/web/dist`, not live Vite assets—always run `bun run dev` from the repository root rather than `apps/server` alone.

### Isolating dev data

Bots created during development are real Claude Code sessions using your Claude subscription and connectors (Gmail, Calendar, Slack, etc.). Always use a separate data directory so test bots stay away from your real ones:

```shell
CLOTS_HOME=/tmp/clots-dev bun run dev
```

If you are doing UI-only work and don't want bots to touch your Claude login or connectors, also point `HOME` to an empty temporary directory. If a real clots server is already running on port `4587`, run your dev build on another port instead of stopping it:

```shell
bun run build
CLOTS_HOME=/tmp/clots-dev CLOTS_PORT=4599 CLOTS_TAILNET=off bun run start
```

### Running the desktop app from source

```shell
bun run build:cli                   # needed for "On this machine" mode
bun run --cwd apps/desktop start
```

The desktop setup screen is a second Vite entry (`apps/web/setup.html`). Run `bun run --cwd apps/desktop build` to rebuild it into `apps/desktop/resources/setup`. Delete `config.json` in Electron's user data directory to test the first-run flow again.

### Tailscale sidecar in dev

When the sidecar binary is built and remote access is enabled, the server starts it automatically. Pass `CLOTS_TAILNET=off` (or disable it in **Preferences**) if you don't need remote access while developing.

## Checks

All four checks must pass before opening a pull request (CI runs the same suite):

```shell
bun run lint
bun run typecheck
bun run test
bun run build
```

| Script | What it runs |
| --- | --- |
| `lint` | `oxlint` and `bun fmt --check` for TypeScript, `go vet` for the sidecar |
| `typecheck` | `tsc --noEmit` in every package |
| `test` | `bun test`, `go test` for the sidecar |
| `build` | Turborepo workspace builds (Vite for web, `go build` for sidecar, etc.) |

To format code, run `bun fmt .` inside the app or package you changed (not at the repository root), or run `bun run lint:fix`.

## End-to-end scripts

`spikes/e2e` contains scripts that exercise a running server through `@clots/client-runtime` using real Claude sessions:

```shell
cd spikes/e2e
bun chat.ts create "Scout" "Say hello."    # create a bot and chat
bun chat.ts send <botId> "And again."      # continue the thread
bun routine.ts <botId>                     # add a routine and wait for it to run
bun browser.ts <botId>                     # browser stream and handoff
bun model.ts <botId> haiku                 # switch models
bun seed.ts                                # populate a fresh server with sample bots
```

## Where changes go

| Change | Location |
| --- | --- |
| New field or RPC | `packages/contracts`, then `apps/server/src/rpc/Handlers.ts` and `packages/client-runtime` |
| Server behavior | `apps/server/src` |
| Database schema change | Add a new migration in `apps/server/src/persistence/Migrations.ts` (never edit a released migration) |
| Client connection & state | `packages/client-runtime` |
| Web interface | `apps/web/src` |
| Mobile interface | `apps/mobile/src` |

See [Architecture](./architecture.md) for how these pieces fit together.

## Conventions

- **Runtime**: Bun is the runtime and package manager. Don't introduce another runtime or package manager.
- **Effect 4**: Use Effect 4 for services, errors, SQL, and RPC. Define services with `Context.Service` and a static `layer`.
- **UI components (`apps/web`)**: Use shadcn components for all controls (`bunx shadcn@latest add <name>` inside `apps/web`). Avoid raw `<button>` or `<input>` elements, and prefer composing compound components over giant prop-heavy components.
- **React hooks (`apps/web` and `apps/mobile`)**: Lint bans `useEffect`, `useLayoutEffect`, `useMemo`, `useCallback`, and `memo`. Use `useMountEffect`, reactive stores, or keyed components instead.
- **Motion**: Animate only `transform` and `opacity`, use the `ease-out` token, keep transitions under 300 ms, and respect `prefers-reduced-motion`.
- **Comments**: Explain *why*, not *what*. Add JSDoc above functions, types, and module constants.
- **Tests**: Add a test with every behavior change that a test can verify, in the same commit.
- **Claude login only**: Never add API key support. clots never reads or stores Claude tokens.

## Commits and pull requests

- Use [Conventional Commits](https://www.conventionalcommits.org): `type(scope): description` in lowercase imperative mood. Valid scopes are package names: `server`, `web`, `desktop`, `mobile`, `sidecar`, `relay`, `demo`, `website`, `contracts`, `client-runtime`, `character`, `oxlint`.
- Keep one logical change per commit so it is easy to review and revert.
- Describe *what* changed and *why* in your pull request.

## Releases

Run the **Release** GitHub Actions workflow on `main` and enter the target version (for example `0.7.3`). The workflow:

1. Runs the CI checks. A failed check stops the release before the tag. If `main` moves while the checks run, the version push fails and no tag exists: run the workflow again.
2. Bumps the version in root `package.json` and tags `v<version>`.
3. Builds the `clots` archives for macOS (Apple Silicon) and Linux (`x64` and `arm64`), `Clots.dmg`, the zip + `latest-mac.yml` auto-update artifacts, and the Linux AppImages + `latest-linux*.yml`.
4. Publishes a GitHub release with those artifacts, `checksums.txt`, and generated release notes.

Installed servers and desktop apps pick up the new release within 15 minutes.

### Signing the desktop app

The release workflow signs and notarizes the macOS app when these GitHub Actions secrets are configured:

| Secret | Value |
| --- | --- |
| `CSC_LINK` | Base64-encoded `.p12` Developer ID Application certificate (`base64 -i Certificate.p12`) |
| `CSC_KEY_PASSWORD` | Password for the `.p12` file |
| `APPLE_API_KEY` | Contents of the App Store Connect API key (`AuthKey_<id>.p8`) |
| `APPLE_API_KEY_ID` | Key ID |
| `APPLE_API_ISSUER` | App Store Connect team Issuer ID |

Without all five secrets (for example, in a fork), the workflow produces an ad-hoc signed, unnotarized DMG—it runs locally, but cannot auto-update.

### Deploying the push relay

Mobile push notifications route through the Cloudflare Worker in `apps/relay` at `push.clots.app`. It is deployed separately from app releases:

```shell
bunx wrangler login
bun run --cwd apps/relay deploy
```

The worker reads its Expo access token from the `EXPO_ACCESS_TOKEN` secret (preserved across deploys). Update it with `bunx wrangler secret put EXPO_ACCESS_TOKEN` inside `apps/relay`.

### Turning the demo server on for a review

An app store reviewer has no clots server of their own. The Cloudflare Worker in `apps/demo` gives them one at `demo.clots.app`, with scripted bots that run no AI model. Turn it on only during a review, because it shares the daily request limit of the Cloudflare account with the push relay:

```shell
bun run --cwd apps/demo on    # before you submit the app
bun run --cwd apps/demo off   # after the review; this also deletes what visitors changed
```

Give the reviewer `https://demo.clots.app` as the server address in the review notes. No login is necessary. Each IP address gets its own copy, which resets about 30 minutes after the last change.

Run `bun run --cwd apps/demo start` to try it on your own computer. A new RPC in `packages/contracts` fails the typecheck of `apps/demo` until the demo answers it.

## Copied code

If you copy code or assets from another project largely unchanged, credit the source in a comment. When the license requires the notice to ship with the copy, place the license file alongside it (for example, `apps/web/public/licenses/Allo-OFL.txt` for the Allo font).
