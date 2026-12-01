# Contributing

Thank you for your interest in clots. This page explains how to run the project on your machine and what a change must pass.

## Issues

[Open an issue](https://github.com/segersniels/clots/issues/new/choose) to report a bug or to suggest a feature. For a bug, add the output of `clots --version` and the steps to reproduce it. For a large change, open an issue before you start, so that we can agree on the approach.

## Set up

Install the tools from [Installing & building](./install.md#requirements) and log in to Claude (`claude auth login`). Then:

```shell
git clone https://github.com/segersniels/clots.git
cd clots
bun install
```

## Run it locally

```shell
bun run dev
```

This starts two processes:

- The server with reload on `http://127.0.0.1:4587`.
- Vite with hot reload on `http://127.0.0.1:5173`. Open this one. It forwards `/rpc`, `/browser` and `/attachments` to the server.

In this mode the sidecar forwards to Vite, not to the server. Your tailnet address (`https://clots.<your-tailnet>.ts.net`) and a desktop app that points at it therefore also get hot reload. The address `http://127.0.0.1:4587` keeps serving the last build from `apps/web/dist`, so do not use it while you develop.

Run `bun run dev` in the repository root. The `dev` script of `apps/server` alone starts no Vite, and then serves the last build.

A change in the server code restarts the server and the sidecar. The bots' sessions stop and resume with the next message.

Use a separate data directory while you develop, so that your test bots stay away from your real ones:

```shell
CLOTS_HOME=/tmp/clots-dev bun run dev
```

The bots you create are real Claude Code sessions. They use your Claude subscription.

To run the built client the way a user does:

```shell
bun run build
bun run start
```

To work on the desktop app, start the server, then:

```shell
bun run build:cli    # "On this machine" installs this build
bun run --cwd apps/desktop start
```

The app's setup page is a second Vite entry of the web client (`apps/web/setup.html`). `bun run --cwd apps/desktop build` builds it into `apps/desktop/resources/setup`. Delete the app's `config.json` in its user data directory to see the first start again.

The sidecar starts with the server when its binary is built and remote access is on. Remote access is on until you turn it off in **Preferences**, or start the server with `CLOTS_TAILNET=off`. It prints a Tailscale login link and waits. You can ignore it for work that does not touch remote access.

## Checks

Run these before you open a pull request. All of them must pass. The CI workflow runs them on each pull request.

```shell
bun run lint
bun run typecheck
bun run test
bun run build
```

| Task | Tool |
| --- | --- |
| `lint` | `oxlint` for TypeScript, `go vet` for the sidecar |
| `typecheck` | `tsc --noEmit` in each package |
| `test` | `bun test` |
| `build` | Vite for the web client, `go build` for the sidecar |

## End-to-end scripts

`spikes/e2e` has scripts that drive a running server through the client runtime. They use real Claude sessions.

```shell
cd spikes/e2e
bun chat.ts create "Scout" "Say hello."    # create a bot and chat
bun chat.ts send <botId> "And again."      # continue the thread
bun routine.ts <botId>                     # add a routine and wait for its run
bun browser.ts <botId>                     # browser, stream and handoff
bun model.ts <botId> haiku                 # switch the model
bun seed.ts                                # fill a new server with sample bots
```

## Where to make a change

| Change | Place |
| --- | --- |
| A new field or RPC | `packages/contracts`, then the server handler and `packages/client-runtime` |
| Server behavior | `apps/server/src` |
| A database change | A new migration in `apps/server/src/persistence/Migrations.ts`. Do not edit a migration that is already released. |
| Client state and connection | `packages/client-runtime` |
| The interface | `apps/web/src` |

See [Architecture](./architecture.md) for how the parts fit.

## Conventions

- **Runtime:** Bun is the runtime and the package manager. Do not add another one.
- **Effect:** use Effect 4 for services, errors, SQL and RPC. Define a service with `Context.Service` and a static `layer`.
- **Interface:** use shadcn components for each control. Add one with `bunx shadcn@latest add <name>` in `apps/web`. Prefer the composition of compound parts over one large component with many props.
- **Motion:** animate only `transform` and `opacity`, use the `ease-out` token, stay under 300 ms, and respect `prefers-reduced-motion`.
- **Comments:** write why, not what. Use JSDoc above functions, types and module constants.
- **Tests:** add a test with each behavior change that a test can prove. Keep it in the same commit.
- **Claude login only:** do not add API key support. clots never reads or stores Claude tokens.

## Commits and pull requests

- Use [Conventional Commits](https://www.conventionalcommits.org): `type(scope): description`, in lowercase imperative mood. The scopes are the package names: `server`, `web`, `desktop`, `sidecar`, `relay`, `contracts`, `client-runtime`, `character`.
- Keep one change per commit, so that a reviewer can read and revert it alone.
- In the pull request, say what changed and why. Keep the change small and complete.

## Releases

Run the **Release** workflow from the Actions tab on `main`, and enter the version, such as `0.2.0`. The workflow:

1. commits the version to the root `package.json` and tags `v0.2.0`,
2. builds the `clots` archives for macOS (Apple Silicon) and Linux (x64 and arm64), `Clots.dmg`, and the zip and `latest-mac.yml` that the app updates itself from,
3. publishes a GitHub release with them, `checksums.txt` and generated notes.

Servers and apps see the new release within an hour. Each server can then update itself from its sidebar, and so can the app.

### Signing the app

The workflow signs the app with a Developer ID and notarizes it when the repository has these Actions secrets:

| Secret | Value |
| --- | --- |
| `CSC_LINK` | The Developer ID Application certificate and its private key, exported as a `.p12` file and encoded with `base64 -i Certificate.p12`. |
| `CSC_KEY_PASSWORD` | The password of the `.p12` file. |
| `APPLE_API_KEY` | The contents of the App Store Connect API key file, `AuthKey_<id>.p8`. |
| `APPLE_API_KEY_ID` | The ID of that key. |
| `APPLE_API_ISSUER` | The issuer ID of the App Store Connect team. |

Without all five, such as in a fork, the app gets an ad-hoc signature and no notarization, as `package:mac` does. Such an app works, but it cannot update itself.

### The push relay

The phone app gets its notifications through the worker in `apps/relay`, which runs on Cloudflare at `push.clots.app`. It is not part of a release. Deploy a change to it by hand:

```sh
bunx wrangler login
bun run --cwd apps/relay deploy
```

The worker reads the Expo access token from its secret `EXPO_ACCESS_TOKEN`. A deploy keeps the secret. Set a new token with `bunx wrangler secret put EXPO_ACCESS_TOKEN` in `apps/relay`.

## Copied code

If you copy code or a file from another project nearly unchanged, credit the project in a comment. When its license requires the notice to travel with the copy, put the license file next to the copy, as `apps/web/public/licenses/Allo-OFL.txt` does for the Allo font in the built app.
