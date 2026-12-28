import type { CharacterMood } from "@clots/character";
import type { CharacterColor, CharacterShape } from "@clots/character/traits";

/** Describes a clot illustration paired with a feature page. */
export interface FeatureClot {
  shape: CharacterShape;
  color: CharacterColor;
  mood: CharacterMood;
}

/** Describes a section inside a feature deep-dive page. */
export interface FeatureSection {
  title: string;
  body: string;
  points: ReadonlyArray<string>;
}

/** Describes a question-and-answer entry rendered in the page FAQ and JSON-LD. */
export interface FeatureFaq {
  question: string;
  answer: string;
}

/** Describes a published feature deep-dive route under `/features/<slug>`. */
export interface FeaturePageData {
  slug: string;
  navTitle: string;
  title: string;
  headline: string;
  summary: string;
  description: string;
  keywords: string[];
  clot: FeatureClot;
  sections: ReadonlyArray<FeatureSection>;
  docLinks: ReadonlyArray<{ href: string; label: string }>;
  faq: ReadonlyArray<FeatureFaq>;
}

/** Focused feature pages highlighting what distinguishes Clots from plain Claude Code or chat wrappers. */
export const FEATURES: ReadonlyArray<FeaturePageData> = [
  {
    slug: "browser",
    navTitle: "Live bot browser",
    title: "Live bot browser and takeover",
    headline: "Every bot has its own Chrome profile, and you can take over at any time",
    summary:
      "Each bot runs a persistent Chrome browser with its own cookies and logins. Watch what it is doing live in the details pane, type a login in the chat when a site asks for one, step in for a captcha, and share a site login with other bots in the same project without exposing passwords.",
    description:
      "Give every Claude Code bot its own persistent Chrome profile with live screen streaming, one-click human takeover for logins or captchas, and domain-scoped login sharing.",
    keywords: [
      "Claude Code browser automation",
      "AI agent live browser takeover",
      "persistent Chrome profile AI bot",
      "captcha handoff AI agent",
    ],
    clot: { shape: "bean", color: "blue", mood: "working" },
    sections: [
      {
        title: "Persistent Chrome profiles per bot",
        body: "Unlike stateless browser tools that forget everything after a run, every bot stores its browser profile on disk under ~/.clots/bots/<bot id>/.browser-profile/.",
        points: [
          "Cookies, local storage, and logged-in sessions survive browser restarts and server reboots.",
          "Clots uses system Chrome or Chromium when available, or downloads Chrome for Testing automatically (on Linux ARM, install Chromium directly).",
          "Chrome launches without the automation flag so websites behave like a normal desktop browser.",
        ],
      },
      {
        title: "Watch live and take over in one click",
        body: "Whenever a bot opens a page, a live preview card appears in its details pane. Click it to open a full interactive window where your mouse, keyboard, and clipboard control the remote browser directly.",
        points: [
          "Includes tab controls, an address bar, back/forward/reload navigation, and one-click URL copy.",
          "When a bot hits a captcha, a passkey prompt, or a payment step, it calls request_handoff and pauses with a Needs you badge.",
          "Complete the step yourself and click I am done so the bot immediately resumes from the same page.",
        ],
      },
      {
        title: "Type a login in the chat",
        body: "When a site asks for a login, the bot shows a password card in the chat. You type the username, password, or one-time code there, and Clots fills it into the bot's browser and submits the form.",
        points: [
          "The card names the site that gets the login. Clots reads that name from the browser, not from the bot, and fills in nothing if the page has moved to another site.",
          "The bot's browser commands wait until the password or code is gone from the page. Clots does not show either to the bot and does not save them.",
          "You can also decline, or open the screen and log in there yourself.",
        ],
      },
      {
        title: "Share site logins without sharing credentials",
        body: "You do not have to sign in to the same dashboard for every bot in a project.",
        points: [
          "Clones automatically start with a copy of their parent bot's browser logins.",
          "In the takeover window, if another bot in the same project is already signed in to that domain, click Use login to copy only that site's cookies and storage.",
          "A bot can also ask in chat to borrow another project bot's login for a domain. Approve once, and neither bot ever sees your raw password.",
        ],
      },
    ],
    docLinks: [
      { href: "/docs/getting-started#the-bots-browser", label: "Browser guide in Getting started" },
      { href: "/docs/architecture", label: "How the browser proxy works" },
    ],
    faq: [
      {
        question: "Do bots share one Chrome browser?",
        answer:
          "No. Every bot has its own separate Chrome profile directory on disk, so cookies and logins stay isolated per bot unless you explicitly share a single domain's session inside a project.",
      },
      {
        question: "Does the bot see my password when I log in for it?",
        answer:
          "Not with the password card. Clots fills the password in itself and pauses the bot's browser commands until it is gone from the page. This guards the bot's normal tools, but it is not a sandbox: a bot runs as the same user as the server, so one that goes looking with its own script could still read the page during the fill. In a takeover that the bot asked for, the bot waits until you click I am done, so it normally does not see your password there either. Login sharing copies only the session data of one site, not the password.",
      },
      {
        question: "Does browser takeover work remotely over Tailscale?",
        answer:
          "Yes. The Clots server proxies the bot's browser stream over WebSocket through the Tailscale sidecar, so you can watch and control a remote server's bot browser right from the desktop app.",
      },
    ],
  },
  {
    slug: "routines",
    navTitle: "Routines and always-on",
    title: "Scheduled routines and an always-on server",
    headline: "Run Claude Code on a schedule, 24/7 on hardware you control",
    summary:
      "Routines send prompts to your bots on a recurring schedule: daily briefings, morning PR reviews, or health checks. Run Clots on a Mac mini, home server, or Linux VPS and connect from the desktop app over Tailscale (mobile app coming soon).",
    description:
      "Schedule recurring Claude Code prompts with presets or cron expressions, run them in main threads or isolated clones, and keep bots running 24/7 on Linux or macOS over Tailscale.",
    keywords: [
      "always-on Claude Code",
      "schedule Claude Code prompts",
      "Claude Code cron job",
      "run Claude Code on VPS",
      "Claude Code Tailscale",
    ],
    clot: { shape: "dollop", color: "amber", mood: "idle" },
    sections: [
      {
        title: "Presets or full 5-field cron schedules",
        body: "Add routines from a bot's details pane, or ask the bot in chat to create, update, or pause its own routines using its built-in MCP tools.",
        points: [
          "Pick a schedule preset or enter any 5-field cron expression (such as 0 9 * * * in the server's local time zone).",
          "Reference private skills with / and other project bots with @ directly inside the routine prompt.",
          "Pause, edit, or delete any routine without losing conversation history.",
        ],
      },
      {
        title: "Run in the main thread or an isolated clone",
        body: "Choose where each scheduled prompt lands so recurring checks never drown out an active discussion.",
        points: [
          "This conversation: sends the prompt directly into the bot's continuous thread so it builds on ongoing context.",
          "A clone of the bot: runs the scheduled task in a nested clone thread that inherits the bot's instructions, skills, model, and browser logins.",
        ],
      },
      {
        title: "Always-on server with private Tailscale access",
        body: "Bots running on a laptop pause when the laptop sleeps. For true 24/7 work, run clots up on a Linux VPS, home server, or always-on Mac.",
        points: [
          "clots up installs a systemd user unit (Linux) or launchd agent (macOS) so the server survives logouts and reboots.",
          "The built-in Go Tailscale sidecar gives your server private HTTPS at https://clots.<your-tailnet>.ts.net with zero open ports and no hosted Clots account.",
          "Connect multiple servers (your Mac plus a remote server) in one desktop app sidebar.",
        ],
      },
    ],
    docLinks: [
      { href: "/docs/getting-started#routines", label: "Routines in Getting started" },
      { href: "/docs/install", label: "Running a 24/7 server" },
      { href: "/docs/remote-access", label: "Remote access with Tailscale" },
    ],
    faq: [
      {
        question: "Do my bots stop when my Mac goes to sleep?",
        answer:
          "Yes, if the server runs on that Mac. Move the server to a machine that stays on (a Linux VPS, home server, or Mac mini) with clots up, and connect to it from the desktop app over Tailscale (mobile app coming soon).",
      },
      {
        question: "Can a bot manage its own routines?",
        answer:
          "Yes. Every Clots session has built-in MCP tools to list, create, update, and delete its own routines.",
      },
      {
        question: "Do I have to open router ports to reach my server remotely?",
        answer:
          "No. The server binds strictly to 127.0.0.1 and exposes private HTTPS only inside your own Tailscale network.",
      },
    ],
  },
  {
    slug: "teamwork",
    navTitle: "Teamwork and PR reviews",
    title: "Teamwork, clones and PR reviews",
    headline: "Organize specialist bots by project and review their pull requests in place",
    summary:
      "Group bots around a repository or project so they share the same working directory and CLAUDE.md, message each other, clone themselves to split tasks in parallel, and open pull requests in a built-in review window.",
    description:
      "Coordinate multiple Claude Code bots inside a project with bot-to-bot messaging, parallel clones, shared repo directories, and an inline GitHub pull request review window.",
    keywords: [
      "multi-agent Claude Code",
      "Claude Code team of bots",
      "Claude Code parallel clones",
      "Claude Code pull request review",
    ],
    clot: { shape: "twin", color: "teal", mood: "working" },
    sections: [
      {
        title: "Bots that message each other",
        body: "Bots in the same project can read each other's threads and send each other messages. A project bot cannot reach the bots of other projects. A bot under Personal can, so it can keep an overview for you.",
        points: [
          "A bot can list the bots it can reach, read their threads, and send messages that trigger a turn in the other bot's conversation.",
          "Use @ mentions in chat to refer to another bot clearly (for example, asking Bob to brief Engineer #1 or asking Designer to review a screenshot).",
          "Each bot keeps its own private memory and continuous Claude Code session.",
        ],
      },
      {
        title: "Parallel clones for splitting work",
        body: "When a bot has several independent jobs, such as reviewing multiple pull requests or investigating separate bugs, it can clone itself.",
        points: [
          "Up to 10 clones per bot appear nested under their parent in the sidebar.",
          "Clones inherit the parent bot's instructions, private skills, model, character, and a copy of its browser logins.",
          "The parent bot can delete finished clones automatically while keeping its main conversation clean.",
        ],
      },
      {
        title: "Inline GitHub pull request review window",
        body: "Whenever a bot links a pull request in chat, open it directly inside Clots to inspect the diff without losing your thread.",
        points: [
          "Comment directly on diff lines, ask the bot questions about specific changes, and submit your GitHub review from the same window.",
          "Uses your existing GitHub CLI (gh) authentication on the server, with no extra GitHub app permissions required.",
        ],
      },
    ],
    docLinks: [
      { href: "/docs/getting-started#projects", label: "Projects and working directories" },
      { href: "/docs/getting-started#bots-working-together", label: "Bots working together" },
      { href: "/templates", label: "Browse the built-in team templates" },
    ],
    faq: [
      {
        question: "Are bots sandboxed from each other inside a project?",
        answer:
          "No. Bots in the same project share the host machine and the project working directory on disk. Clots separates each bot's memory, private skills, thread history, and Chrome profile.",
      },
      {
        question: "What do I need for the pull request review window?",
        answer:
          "Install and authenticate the GitHub CLI (gh) on the machine running the Clots server.",
      },
      {
        question: "How many clones can a bot create?",
        answer:
          "A bot can have up to 10 active clones at a time. Clones cannot create further clones.",
      },
    ],
  },
  {
    slug: "claude-code",
    navTitle: "Claude Code native",
    title: "Claude Code skills, memory and approvals",
    headline: "Everything you set up in Claude Code, always on",
    summary:
      "Every bot is a real Claude Code session running through the Claude Agent SDK with your existing Claude subscription. No API keys, no separate ecosystem to rebuild, and interactive approval cards whenever the permission classifier asks.",
    description:
      "Run persistent Claude Code sessions with your Pro, Max, Team, or Enterprise subscription. Inherit ~/.claude skills, MCP servers, and connectors while adding per-bot skills, memory, and approvals.",
    keywords: [
      "Claude Code subscription GUI",
      "Claude Agent SDK bots",
      "Claude Code without API key",
      "Claude Code MCP servers",
      "Claude Code auto permission mode",
    ],
    clot: { shape: "grape", color: "green", mood: "idle" },
    sections: [
      {
        title: "Your Claude subscription, zero API keys",
        body: "Clots starts the Claude Code CLI you already logged in to. It never reads, stores, or forwards your Claude tokens, and it intentionally does not support API keys.",
        points: [
          "Works with Claude Pro, Max, Team, and Enterprise subscriptions.",
          "Switch any bot between Haiku, Sonnet, Opus, and Fable mid-thread. Clots stores only the model family so Claude Code uses the latest release on your plan.",
          "Threads resume the exact same Claude Code session after server restarts and updates.",
        ],
      },
      {
        title: "Inherits your ~/.claude setup plus per-bot skills",
        body: "Clots enables user, project, and local setting sources in Claude Code so nothing you already configured goes to waste.",
        points: [
          "Every bot immediately inherits your global ~/.claude skills, plugins, MCP servers, claude.ai connectors, and permission rules.",
          "Each bot also has its own private skills in ~/.clots/bots/<bot id>/plugin/skills/. Both you and the bot can create or edit them live.",
          "Durable automatic memory lives in ~/.clots/bots/<bot id>/memory/, isolated per bot.",
        ],
      },
      {
        title: "Auto permission mode with clear approval cards",
        body: "Bots run in Claude Code's auto permission mode so routine work flows uninterrupted while risky actions wait for you.",
        points: [
          "Claude Code's built-in classifier automatically allows safe tool calls and blocks dangerous ones.",
          "When the classifier is unsure, the bot pauses, marks itself Needs you, and posts an approval card with Allow once, Always allow, or Skip.",
          "Full-text search (⌘K / Ctrl+K) indexes every bot and message in SQLite FTS5, and desktop notifications tell you the moment a bot finishes or needs input (mobile app coming soon).",
        ],
      },
    ],
    docLinks: [
      { href: "/docs/config", label: "Configuration, data layout, and permissions" },
      { href: "/docs/getting-started#bot-skills", label: "Managing bot skills" },
      { href: "/docs/getting-started#approvals", label: "How approvals work" },
    ],
    faq: [
      {
        question: "Does Clots work with OpenAI, Gemini, or local Ollama models?",
        answer:
          "No. Clots runs Claude only via Claude Code and the Claude Agent SDK, so every bot keeps full native compatibility with Claude Code sessions, skills, connectors, and permission modes.",
      },
      {
        question: "Where is my bot data stored?",
        answer:
          "Bots, threads, messages, routines, skills, and browser profiles live locally in ~/.clots/. Claude Code's underlying session transcripts stay in your ~/.claude/projects/ directory.",
      },
      {
        question: "Can I run two Clots instances with two different Claude accounts?",
        answer:
          "Yes. Set separate CLAUDE_CONFIG_DIR, CLOTS_HOME, and CLOTS_PORT environment variables when starting the second server.",
      },
    ],
  },
];

/** Looks up a feature page definition by slug. */
export function getFeature(slug: string): FeaturePageData | undefined {
  return FEATURES.find((feature) => feature.slug === slug);
}
