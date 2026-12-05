# Configuration

clots doesn't require a configuration file. A small set of environment variables controls where data is stored, which port the server listens on, and which Claude account it uses.

## Environment variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `CLOTS_HOME` | `~/.clots` | Data directory for the database, bot folders, and Tailscale state |
| `CLOTS_PORT` | `4587` | Loopback port the server binds to |
| `CLAUDE_CONFIG_DIR` | `~/.claude` | Claude Code config directory (determines which Claude account bots use) |
| `CLOTS_TAILNET` | `on` | Set to `off` to keep the server off Tailscale. `clots up --local` sets this; toggling **Expose over Tailscale** in **Preferences** overrides it |
| `CLOTS_TAILNET_HOSTNAME` | `clots` | Tailscale node name of the server. See [Remote access](./remote-access.md) |
| `CLOTS_RELEASES_URL` | The latest clots release on GitHub | Release API address that `clots update` and the update check read. A fork points it at its own releases |
| `AGENT_BROWSER_EXECUTABLE_PATH` | System Chrome/Chromium, or Chrome for Testing in `~/.clots/tools` | Override the Chrome/Chromium binary used by bot browsers |

`clots up` captures `PATH` and each variable in this table from your shell into the background service. Re-run `clots up` after changing any of those variables.

### Running a second instance or Claude account

To run a separate clots server with a different Claude account, log in using another `CLAUDE_CONFIG_DIR` and pass a separate data directory and port:

```shell
CLAUDE_CONFIG_DIR=~/.claude-work claude auth login
CLAUDE_CONFIG_DIR=~/.claude-work CLOTS_HOME=~/.clots-work CLOTS_PORT=4588 clots serve
```

## Data directory layout

```text
~/.clots/
  clots.db                  SQLite database (bots, threads, messages, schedules, projects, push devices)
  remote-access             Saved toggle choice for Tailscale remote access
  bots/<bot id>/            Per-bot directory
    memory/                 Bot's automatic Claude Code memory
    CLAUDE.md               Optional instructions/notes loaded into every session
    plugin/skills/          Bot's own private skills (one folder with SKILL.md per skill)
    attachments/            Files uploaded to the bot in chat
    .browser-profile/       Persistent Chrome profile and logins for this bot
  tailscale/                Tailscale sidecar state and status.json
  tools/                    Downloaded Chrome for Testing (when no system Chrome is present)
  logs/                     Rotating client diagnostics logs (diagnostics.log)
```

Back up `~/.clots` to preserve your bots, chat history, routines, skills, and browser profiles. Note that Claude Code's underlying session transcripts are stored in your Claude config directory (`~/.claude/projects/`), not inside `~/.clots`.

## What bots inherit from Claude Code

clots starts each Claude Code session with the `user`, `project`, and `local` setting sources enabled. Bots automatically have access to your Claude Code skills, plugins, MCP servers, claude.ai connectors, and permission rules from `~/.claude/settings.json`.

If a bot belongs to a project with a directory, it also loads that directory's `CLAUDE.md`, project skills, and `.claude` settings.

## Permissions

Bots run in Claude Code's `auto` permission mode:

- Claude Code's built-in classifier automatically allows safe tool calls and blocks dangerous ones.
- When the classifier cannot decide, the tool call pauses and appears as an approval card in the chat thread.
- The `AskUserQuestion` tool is disabled so bots ask clarifying questions directly in chat instead of blocking on a CLI prompt.
