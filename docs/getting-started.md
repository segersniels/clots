# Getting started

Open the Clots desktop app (a mobile app is coming soon).

## Create a bot

1. Click **+** in the sidebar and choose **New bot** (or press `⌘N` on macOS / `Ctrl+N` elsewhere).
2. Enter a name, pick a shape and color for the bot's character, and optionally choose a **Project**.
   - Want a head start? Click **Templates** in the top-right corner of the dialog to pick a ready-made bot with prewritten instructions and skills. You can customize everything afterward.
3. Click **Create bot**.
4. Write the bot's **Instructions** in the details pane (or from the prompt on a brand-new thread). Instructions are appended to Claude Code's system prompt and tell the bot what it does and how to behave.

Each bot gets its own data directory under `~/.clots/bots/<bot id>/`. Its automatic Claude Code memory lives in `memory/`, separate from every other bot, and any `CLAUDE.md` file placed there loads into every session.

## Projects

A project groups related bots together and can optionally point to a folder on the server, such as a git repository.

1. Click **+** in the sidebar and choose **New project**.
2. Enter a name and, optionally, a directory on the server (for example `~/code/my-app`).
3. Assign bots to the project when creating them, or right-click an existing bot in the sidebar and choose **Move to**.

Bots inside a project with a directory run with that folder as their working directory, so they automatically pick up its `CLAUDE.md`, project skills, and `.claude` settings. Each bot's personal memory still stays in `~/.clots/bots/<bot id>/`.

> [!NOTE]
> Moving a bot to a different project starts a fresh Claude Code session because sessions are tied to a working directory. Your chat history stays visible in clots, but the bot will not recall earlier messages in the new session.

- Projects appear as collapsible sections in the sidebar. Bots without a project live under **Personal**.
- Right-click any project header to create a **New bot** in it, **Rename** it, or **Delete** it. Deleting a project moves its bots to **Personal** and leaves the folder on disk untouched.
- Drag bots or project headers in the sidebar to reorder them.

## Chat

Every bot has a single continuous thread. Type a message and press `Enter` to send (`Shift+Enter` for a new line).

- While a bot works, a collapsible status row shows its current tool call. Click it to inspect each step. Once the turn finishes, the steps remain in the thread as a collapsed summary ("Worked for …").
- Click the stop button (■) to interrupt a running turn.
- If a bot spawns background subagents or shell commands, a **running** pill appears in the thread header. Click it to see active background tasks and stop any of them individually.
- Type `/` or `$` to insert one of the bot's skills, or `@` to mention another bot. Both appear as inline chips.
- Threads survive server restarts—clots resumes the same Claude Code session automatically, and the app reopens the last bot you viewed.

### Search and keyboard shortcuts

Press `⌘K` or `⌘F` (macOS) / `Ctrl+K` or `Ctrl+F` (Linux/Windows) to open quick search. From there you can:

- Jump to any bot or create a new one.
- Search full message text across every thread and jump straight to the matching message.
- Run quick actions (create a bot or project, switch themes, check for updates, open account settings).

Other shortcuts:

- `⌘N` / `Ctrl+N`: create a new bot.
- `⌘1`–`⌘9` / `Ctrl+1`–`Ctrl+9`: switch to your most recent bots.

## Sidebar actions

Right-click a bot in the sidebar to:

- **Mark as unread** / **Mark as read**: unread bots show an indicator dot.
- **Mute** / **Unmute**: a muted bot gives no notification and no indicator dot when it finishes a reply. It still calls you when it needs you. Its clones follow it.
- **Pin** / **Unpin**: pin favorite bots to the top of the sidebar while keeping them in their project.
- **Move to**: move a bot to another project or **Personal**. Its clones move with it (clones cannot be moved independently).
- **Rename**: rename the bot inline.
- **Duplicate**: create an independent copy of the bot with the same instructions, character, model, and project, starting with an empty thread and no notes.
- **Delete**: permanently delete the bot along with its clones, thread history, routines, notes, and browser profile.

## Details pane

Click the bot's name at the top of the chat to open or close the details pane on the right. On wide windows you can drag the divider to resize it (double-click the divider to reset the width).

The details pane holds the bot's:

- **Model** picker at the top left.
- **Character and name** (click either to edit).
- **Live browser screen** (appears whenever the bot has a browser open).
- **Instructions** (click the expand icon for a larger editor on long instructions).
- **Skills** owned by this bot.
- **Routines** scheduled for this bot.

## Bot skills

In addition to your global `~/.claude` skills and any project skills, each bot can have its own private skills stored in `~/.clots/bots/<bot id>/plugin/skills/`.

1. Open the details pane and click **+** next to **Skills**.
2. Give the skill a lowercase name (such as `pricing-page`), describe when the bot should use it, and write the steps.
3. Click **Add skill** (or press `⌘Enter` / `Ctrl+Enter`).

You can also ask a bot in chat to create or update its own skills—it has a built-in tool for this and the Skills list updates live.

- If a bot's own skill has the same name as one of your `~/.claude` skills, the bot's version takes precedence for that bot.
- Clones automatically inherit the skills of the bot they mirror (shown read-only on the clone).

## Files and images

Paste files or images into the message field, drag and drop them, or click **+** next to the input. You can send files with or without text.

- Images (PNG, JPEG, GIF, WebP) are shown directly to the bot.
- Every uploaded file is also saved to the bot's `attachments/` folder and its path is passed to the bot so it can read or process it.
- Maximum file size is **10 MB** per file.

## Approvals

Bots run in Claude Code's `auto` permission mode: a built-in classifier automatically allows safe tool calls and blocks dangerous ones. When the classifier is unsure, the bot pauses and shows an approval card in the thread:

- **Allow once**: run this single tool call.
- **Always allow**: run it and save a permission rule so the bot won't ask again for similar calls.
- **Skip**: deny the call and let the bot continue without it.

A bot waiting on an approval (or browser handoff) displays **Needs you** with a blue indicator in the sidebar.

## The bot's browser

Every bot gets its own persistent Chrome profile, so cookies and logins stay across sessions. When a bot opens a browser, a live preview card appears in its details pane.

- Click the preview to **take over** in a full window where your mouse and keyboard control the page directly. Pasting sends your clipboard into the remote page.
- The take-over window includes tab controls (**+** / **×**), an address bar, navigation buttons (back, forward, stop, reload), and shortcuts to copy the URL or open it in your own browser.
- Click **Give back** when you are done to return control to the bot.
- Click **Stop** on the preview card to close the bot's browser (its profile and logins stay saved).
- When a site asks for a login, the bot shows a **password card** in chat. Type the username, password, or one-time code there and click **Log in**. clots fills it into the bot's browser and submits the form. It does not show the password or code to the bot and does not save them. You can also click **Open screen** to log in there yourself, or **Decline**.
- When a bot hits a captcha, passkey prompt, or payment step, it asks for a **handoff** in chat. Take over, complete the step, and click **I am done** so the bot can continue.

### Sharing logins between bots

You don't have to log in to the same website repeatedly for every bot in a project:

- **Clones** automatically start with a copy of the browser logins from the bot they mirror.
- **In the take-over window**: if another bot in the same project is already logged in to the current site, a banner appears above the page. Click **Use login** (or pick a bot if multiple are logged in) to copy that site's session.
- **On request**: if a bot visits a site where another bot in the same project is logged in, it can ask you in chat to borrow the login. Click **Allow** to copy it, or **Skip**.

clots copies only the cookies and site data for that single domain and reloads the page—the bot never sees the raw credentials. Because both bots then share a session, some websites may sign one of them out.

## Bots working together

Bots in the same project can collaborate. A bot under **Personal** can also read and message the bots of all your projects, so it can keep an overview for you. A project bot cannot reach Personal or other projects.

- **Messaging**: a bot can list the other bots that it reaches, read their threads, and send them messages. Mention a bot with `@` to refer to it clearly. Sending a message starts a turn in the other bot's thread, where its reply stays.
- **Cloning**: a bot, also one under **Personal**, can clone any bot in its own project to split work in parallel (for example, one clone per pull request). Clones appear nested under their parent bot in the sidebar, inherit its instructions, skills, character, model, and browser logins, and report back when finished.
  - A bot can have up to **10 clones**. Clones cannot create further clones.
  - The bot that created a clone can delete it. A clone will only delete itself if you explicitly ask it to.

## Models

Use the model menu at the top-left of the details pane to switch between **Haiku**, **Sonnet**, **Opus**, and **Fable**. Changes take effect immediately, even mid-thread. clots stores only the model family, so Claude Code always picks the latest version available on your subscription.

New bots default to **Opus**. Clones always match the model of their parent bot.

## Routines

A routine sends a prompt to a bot on a recurring schedule (in the server's local time zone).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/routines-dark.png" />
  <img src="./assets/routines-light.png" alt="The routines of a bot: each row shows the prompt, the next run and the schedule. A row's menu holds Edit, Pause and Delete." width="45%" />
</picture>

1. Open the details pane and click **+** next to **Routines**.
2. Enter the prompt (you can use `/` for skills and `@` for bots).
3. Choose a schedule preset, or pick **Custom…** and enter a 5-field cron expression (such as `0 9 * * *`).
4. Choose where the routine runs:
   - **This conversation**: sends the prompt directly into the bot's main thread.
   - **A clone of \<bot\>**: runs in a dedicated clone thread under the bot so scheduled runs don't clutter your main conversation.
5. Click **Add routine**.

You can also ask a bot in chat to create, edit, pause, or delete routines for you. Each routine displays its next scheduled run, and its **…** menu lets you edit, pause, resume, or delete it. If the server was offline when a routine was due, it runs once when the server starts back up.

## Account, usage, and notifications

Click the circular account icon at the bottom of the sidebar to:

- Check your **Claude subscription usage** (session, weekly, and per-model limits). The ring around the icon reflects whichever limit is closest to 100%.
- Toggle **Notifications** on or off in the desktop app. clots notifies you when a bot finishes a reply or needs your attention, unless you already have that conversation open.
- Switch the **Theme** between System, Light, and Dark.
- Open **Preferences** (when running a local server from the Mac app) to enable or disable remote access over Tailscale.
