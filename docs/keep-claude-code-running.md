# How to keep Claude Code running 24/7

To keep Claude Code running 24/7, run it on a machine that never sleeps, and start it from something that outlives your terminal: tmux, a background session, or a scheduler such as cron. If the work is a scheduled job on a GitHub repository, Anthropic can run it in the cloud and you need no machine at all.

Which one fits depends on what you want to keep alive.

| You want | Use | Needs your machine on |
| --- | --- | --- |
| One long session that survives a closed terminal | tmux or `claude --bg` | Yes |
| The same prompt on a schedule, with local files | cron and `claude -p` | Yes |
| A schedule without a machine of your own | Cloud scheduled tasks (`/schedule`) | No |
| Several bots you can message at any time | [clots](./install.md) | Yes |

## 1. Use a machine that stays on

A laptop that sleeps pauses everything on it. Use a home server, a Mac that stays on, or a small Linux VPS. [Install Claude Code](https://code.claude.com/docs/en/setup) there and log in once:

```shell
claude auth login
```

A login ends after a while, even if you use Claude Code every day. When it does, log in again. For scripts, run `claude setup-token` instead: it creates a token that is valid for one year. Set it as `CLAUDE_CODE_OAUTH_TOKEN` in the script's environment.

> [!NOTE]
> Remove `ANTHROPIC_API_KEY` from the environment if you want to use your subscription. Claude Code prefers the API key when both are set.

## 2. Keep one session open

With tmux, the session keeps running after you close the SSH connection:

```shell
tmux new -s claude
claude
```

Press `Ctrl+B`, then `D` to detach. Run `tmux attach -t claude` to come back.

Claude Code can also do this itself. `claude --bg "<prompt>"` starts a session without a terminal, and `claude agents` lists your background sessions so that you can open one and reply.

Neither one keeps running through a reboot. After a restart, use `claude --resume` to continue the conversation, or open the background session in `claude agents` and reply to it.

## 3. Run a prompt on a schedule

`claude -p` runs one prompt and exits, so cron can start it. This entry runs every weekday at 9:00:

```shell
0 9 * * 1-5 cd ~/code/my-app && ~/.local/bin/claude -p "Summarize the commits since yesterday" --permission-mode dontAsk --allowedTools "Bash(git log *)" < /dev/null >> ~/claude-daily.log 2>&1
```

- Use the full path to `claude`, because cron has a short `PATH`. `which claude` prints it.
- Nobody is there to approve a tool call. `dontAsk` denies everything that you did not allow with `--allowedTools`.
- Each run starts a new conversation. It does not remember the previous run.

If you use the Claude desktop app, its [scheduled tasks](https://code.claude.com/docs/en/desktop-scheduled-tasks) do this without cron. They run only while the app is open and the computer is awake.

For a check inside an open session, `/loop` repeats a prompt. It stops when the session closes, and a recurring task expires after 30 days.

## 4. Let Anthropic run it

Cloud scheduled tasks run on Anthropic's infrastructure, so they work while your laptop is closed. Create one with `/schedule` or at [claude.ai/code/routines](https://claude.ai/code/routines).

They start from a fresh clone of your repository, so they do not see the files on your machine. The shortest interval is one hour. The feature is in [research preview](https://code.claude.com/docs/en/routines).

## 5. Run bots that stay on

The options above keep a session or a job alive. clots is for when you want bots that you can message at any time, each with its own memory, browser and routines. Every bot is a real Claude Code session on your own machine, and it uses your Claude subscription.

On the machine that stays on, [install the CLI](./install.md) and run:

```shell
clots up
```

- It installs a systemd or launchd service, so the server comes back after a reboot, and bots continue the same conversation.
- A routine sends a prompt on a schedule, into the bot's own conversation or into a clone. If the server was off when a routine was due, it runs once when the server starts.
- When Claude Code cannot decide if an action is safe, the bot waits and shows you an approval card.
- You reach it from the desktop app over your own [Tailscale network](./remote-access.md).

clots is not the right tool if you only need one nightly script. Use cron for that. Bots also share the machine and are not isolated from each other.

## Common questions

### Does Claude Code keep running when I close my laptop?

No. A local session pauses when the laptop sleeps. Move it to a machine that stays on, or use a cloud scheduled task.

### Does running it all day use up my subscription?

It uses the same limits as your normal sessions. `claude -p` also [draws from your subscription limits](https://support.claude.com/en/articles/15036540) when you are signed in with your Claude plan.

### Is it safe to leave Claude Code alone?

Give it only the tools it needs. Do not use `bypassPermissions` on a machine you care about: Anthropic's docs reserve it for isolated containers and VMs.
