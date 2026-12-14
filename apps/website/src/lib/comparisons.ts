import type { CharacterMood } from "@clots/character";
import type { CharacterColor, CharacterShape } from "@clots/character/traits";

/** Represents one row in a side-by-side comparison table. */
export interface ComparisonRow {
  dimension: string;
  clots: string;
  other: string;
}

/** Represents a comparison page published under `/compare/<slug>`. */
export interface ComparisonPageData {
  slug: string;
  competitor: string;
  title: string;
  headline: string;
  tldr: string;
  description: string;
  keywords: string[];
  clot: { shape: CharacterShape; color: CharacterColor; mood: CharacterMood };
  rows: ReadonlyArray<ComparisonRow>;
  chooseClots: ReadonlyArray<string>;
  chooseOther: ReadonlyArray<string>;
  faq: ReadonlyArray<{ question: string; answer: string }>;
}

/** Honest, factual comparisons answering the main alternative queries buyers search for. */
export const COMPARISONS: ReadonlyArray<ComparisonPageData> = [
  {
    slug: "grok-bot",
    competitor: "Grok Bot",
    title: "Clots vs Grok Bot",
    headline: "Looking for Grok Bot for Claude Code?",
    tldr: "Clots brings the always-on bot workflow popularized by Grok Bot to Claude Code, running on your own Mac or Linux server using the Claude subscription you already pay for, with zero hosted accounts and MIT open-source code.",
    description:
      "Compare Clots and Grok Bot side by side: local self-hosted Claude Code bots on your Claude subscription vs hosted cloud Grok bots.",
    keywords: [
      "Grok Bot for Claude Code",
      "Grok Bot alternative",
      "open source Grok Bot",
      "Clots vs Grok Bot",
      "always-on Claude Code bots",
    ],
    clot: { shape: "tumble", color: "red", mood: "working" },
    rows: [
      {
        dimension: "Models & billing",
        clots:
          "Claude only (Haiku, Sonnet, Opus, Fable) via your existing Claude Code subscription. No API keys or extra Clots fee.",
        other:
          "Grok Bot picks the model for each task, with no model picker. Needs a paid subscription.",
      },
      {
        dimension: "Where bots run",
        clots:
          "On hardware you control: your Mac, a Linux desktop, a Mac mini, or a VPS. Reached remotely over your own Tailscale network.",
        other: "One hosted cloud computer per account, shared by all your bots.",
      },
      {
        dimension: "Code & local environment",
        clots:
          "Real Claude Code sessions in your local repos, inheriting your ~/.claude skills, plugins, MCP servers, connectors, and git/gh tooling.",
        other: "Runs inside xAI's cloud environment with connectors and MCP integrations.",
      },
      {
        dimension: "Browser automation",
        clots:
          "Dedicated persistent Chrome profile per bot with live screen preview, one-click takeover for logins/captchas, and domain login sharing.",
        other: "Built-in browser on the shared cloud computer, with one screen per bot.",
      },
      {
        dimension: "Routines & teamwork",
        clots:
          "Scheduled routines (main thread or clone), project-scoped bot-to-bot messaging, parallel clones, and an inline GitHub PR review window.",
        other: "Routines, skills, multi-bot collaboration, and interactive Library pages.",
      },
      {
        dimension: "Privacy & license",
        clots:
          "MIT open source. No hosted Clots service, no Clots accounts, and your files stay on disk in ~/.clots.",
        other: "Hosted service run by the vendor.",
      },
    ],
    chooseClots: [
      "You already use Claude Code and want always-on bots powered by your existing Claude Pro, Max, Team, or Enterprise subscription.",
      "You want bots working directly in your local git repositories with your existing CLAUDE.md files, skills, MCP servers, and GitHub CLI.",
      "You prefer open-source software running on your own machine or VPS with no third-party hosted account.",
    ],
    chooseOther: [
      "You want a hosted cloud computer with no server of your own to maintain, and you are fine with Grok Bot picking the model.",
      "You want hosted interactive dashboard Pages and a managed cloud Library out of the box.",
    ],
    faq: [
      {
        question: "Is Clots an open-source Grok Bot alternative for Claude Code?",
        answer:
          "Yes. Clots is MIT-licensed and gives you persistent, always-on Claude Code bots with their own instructions, memory, live Chrome browser, scheduled routines, and project teamwork on your own hardware.",
      },
      {
        question: "Do I need an Anthropic API key to use Clots?",
        answer:
          "No. Clots works exclusively with your existing Claude Code subscription login (Pro, Max, Team, or Enterprise).",
      },
      {
        question: "Can I use Clots from my phone like a hosted app?",
        answer:
          "A mobile app is coming soon. Today you connect to your local or remote server from the Mac or Linux desktop app over your private Tailscale network.",
      },
    ],
  },
  {
    slug: "openai-dots",
    competitor: "OpenAI Dots",
    title: "Clots vs OpenAI Dots",
    headline: "Open-source Claude Code bots on your machine vs OpenAI Dots in the cloud",
    tldr: "OpenAI Dots gives ChatGPT users always-on background agents running on OpenAI cloud computers. Clots brings that same persistent bot workflow to Claude Code on your own Mac or Linux server, using your existing Claude subscription with no hosted Clots account.",
    description:
      "Compare Clots and OpenAI Dots side by side: local self-hosted Claude Code bots on your Claude subscription vs cloud-hosted OpenAI Dots inside ChatGPT.",
    keywords: [
      "OpenAI Dots alternative",
      "OpenAI Dots for Claude",
      "open source OpenAI Dots",
      "Clots vs OpenAI Dots",
      "always-on Claude Code bots",
    ],
    clot: { shape: "dollop", color: "amber", mood: "working" },
    rows: [
      {
        dimension: "Models & billing",
        clots:
          "Claude only (Haiku, Sonnet, Opus, Fable) via your existing Claude Code subscription. No API keys or extra Clots fee.",
        other: "OpenAI models through supported ChatGPT subscription plans.",
      },
      {
        dimension: "Where bots run",
        clots:
          "On your own Mac, Linux desktop, Mac mini, or VPS. Reached from the desktop app over your own Tailscale network (mobile app coming soon).",
        other:
          "Cloud computers hosted and managed by OpenAI, accessible across ChatGPT desktop and mobile apps.",
      },
      {
        dimension: "Local repos & developer tools",
        clots:
          "Native Claude Code sessions in your local folders, inheriting ~/.claude skills, plugins, MCP servers, connectors, git, and GitHub CLI.",
        other:
          "Cloud workspace with ChatGPT app connectors, plugins, and optional local integrations.",
      },
      {
        dimension: "Browser automation",
        clots:
          "Persistent Chrome profile per bot on disk with live screen preview, one-click human takeover for logins or captchas, and domain login sharing.",
        other: "Built-in cloud browser inside each Dot's hosted environment.",
      },
      {
        dimension: "Routines & teamwork",
        clots:
          "Scheduled routines in main threads or isolated clones, project-scoped bot-to-bot messaging, up to 10 clones per bot, and inline GitHub PR reviews.",
        other:
          "Ongoing background goals, background research, ChatGPT memory, and connected workspace apps.",
      },
      {
        dimension: "Privacy & license",
        clots:
          "MIT open source. No hosted Clots service, no Clots accounts, and all bot data stays on disk in ~/.clots.",
        other: "Hosted service inside ChatGPT.",
      },
    ],
    chooseClots: [
      "You already use Claude Code and want always-on bots powered by your Claude Pro, Max, Team, or Enterprise subscription.",
      "You want bots operating directly inside your local repositories with your existing CLAUDE.md, skills, MCP servers, and GitHub PR review workflow.",
      "You want MIT open-source software running on your own hardware instead of a cloud computer hosted by a third party.",
    ],
    chooseOther: [
      "You already live inside ChatGPT and want OpenAI's models, ChatGPT memory, and zero-setup hosted cloud computers.",
      "You want mobile app access today and broad built-in consumer and office connectors managed by OpenAI.",
    ],
    faq: [
      {
        question: "Is Clots an open-source alternative to OpenAI Dots for Claude?",
        answer:
          "Yes. Clots is MIT-licensed and runs persistent, always-on Claude Code bots on your own Mac or Linux machine, each with its own instructions, memory, Chrome profile, routines, and project teamwork.",
      },
      {
        question: "Does Clots run in the cloud like OpenAI Dots?",
        answer:
          "No. Clots has no hosted service. You run it locally on your Mac or Linux computer, or on your own always-on Mac mini or Linux VPS reached privately over Tailscale.",
      },
      {
        question: "Does Clots have a mobile app like ChatGPT?",
        answer:
          "A mobile app is coming soon. Today you connect to your local and remote Clots servers from the Mac and Linux desktop app.",
      },
    ],
  },
  {
    slug: "meta-muse",
    competitor: "Meta Muse",
    title: "Clots vs Meta Muse",
    headline: "Self-hosted Claude Code bots for builders vs Meta's hosted personal agent",
    tldr: "Meta Muse is a consumer and small-business personal agent hosted by Meta and tightly integrated with Meta's apps. Clots is an open-source Claude Code workspace built for running always-on bots on your own machine with your Claude subscription.",
    description:
      "Compare Clots and Meta Muse side by side: self-hosted open-source Claude Code bots on your hardware vs Meta's hosted personal AI agent.",
    keywords: [
      "Meta Muse alternative",
      "open source Meta Muse",
      "Meta Muse for Claude Code",
      "Clots vs Meta Muse",
      "self-hosted AI bot app",
    ],
    clot: { shape: "bud", color: "pink", mood: "idle" },
    rows: [
      {
        dimension: "Models & billing",
        clots:
          "Claude only (Haiku, Sonnet, Opus, Fable) via your existing Claude Code subscription. Free and open source under MIT.",
        other: "Meta's custom models hosted under Meta's consumer and paid Muse plans.",
      },
      {
        dimension: "Where bots run",
        clots:
          "On your own Mac, Linux desktop, or always-on VPS, connected from the desktop app over Tailscale (mobile app coming soon).",
        other:
          "Meta's hosted cloud infrastructure, accessible on iOS, Android, macOS, and the web.",
      },
      {
        dimension: "Primary focus",
        clots:
          "Developer and power-user workflows built on Claude Code: local repositories, private skills, scheduled routines, multi-bot projects, and GitHub PR reviews.",
        other:
          "Everyday personal tasks, lifestyle logistics, and small-business workflows tied to email, calendar, Instagram, Facebook, and WhatsApp.",
      },
      {
        dimension: "Browser & approvals",
        clots:
          "Dedicated local Chrome profile per bot with live screen preview, one-click takeover for logins or captchas, and Claude Code auto permission approvals.",
        other:
          "Hosted visual browser and Sentinel permission system asking for approval before consequential actions.",
      },
      {
        dimension: "Customization & extensibility",
        clots:
          "Plain Markdown instructions, editable private SKILL.md plugins, inherited ~/.claude MCP servers and connectors, and 7 built-in team templates.",
        other: "Voice styles, functional spaces, and app connectors, including custom connectors.",
      },
      {
        dimension: "Data ownership",
        clots:
          "No Clots account and no hosted Clots backend. Conversations, memory, skills, and browser profiles stay on your machine in ~/.clots.",
        other: "Cloud-hosted service run by Meta.",
      },
    ],
    chooseClots: [
      "You want always-on Claude Code bots working directly in your local codebases, tools, and MCP servers.",
      "You prefer open-source software that keeps your files, memory, and browser profiles on hardware you own.",
      "You want multiple specialist bots collaborating inside a project, cloning tasks in parallel, and reviewing GitHub pull requests.",
    ],
    chooseOther: [
      "You want a hosted consumer agent for everyday errands, personal calendar and inbox tasks, or managing Facebook and Instagram pages.",
      "You want ready-made iOS and Android apps today without running anything on your own computer or server.",
    ],
    faq: [
      {
        question: "How is Clots different from Meta Muse?",
        answer:
          "Meta Muse is a cloud-hosted consumer agent from Meta built around personal errands and Meta's apps. Clots is MIT open source, runs on your own machine with your Claude Code subscription, and focuses on local files, developer workflows, persistent bot browsers, and multi-bot projects.",
      },
      {
        question: "Does Clots require creating an account?",
        answer:
          "No. Clots has no accounts and no hosted server. It uses your existing Claude Code login directly on your own machine.",
      },
    ],
  },
  {
    slug: "openclaw",
    competitor: "OpenClaw",
    title: "Clots vs OpenClaw",
    headline: "Dedicated Claude Code workspace vs omnichannel agent gateway",
    tldr: "Clots is built specifically for Claude Code users who want a ready-to-use desktop app (with a mobile app coming soon), live per-bot Chrome browsers, built-in PR reviews, and zero gateway wiring. OpenClaw is built to connect many models across WhatsApp, Telegram, Discord, Slack, and dozens of chat channels.",
    description:
      "Honest comparison of Clots and OpenClaw: native Claude Code desktop workspace with live browser takeover vs multi-model omnichannel messaging gateway.",
    keywords: [
      "Clots vs OpenClaw",
      "OpenClaw alternative for Claude Code",
      "OpenClaw vs Clots",
      "Claude Code GUI app",
    ],
    clot: { shape: "bean", color: "blue", mood: "idle" },
    rows: [
      {
        dimension: "Core focus",
        clots:
          "Dedicated multi-bot workspace built strictly on Claude Code and the Claude Agent SDK.",
        other:
          "Model-agnostic personal assistant gateway routing across chat platforms you already use.",
      },
      {
        dimension: "Where you talk to bots",
        clots:
          "Clots Mac and Linux desktop app (mobile app coming soon) connected over Tailscale, with full tool-call traces, approval cards, and PR diffs.",
        other:
          "Messaging channels (WhatsApp, Telegram, Discord, Slack, iMessage, Signal, and more) plus a web control UI.",
      },
      {
        dimension: "Models & billing",
        clots: "Claude subscription only (Pro, Max, Team, Enterprise). No API key support.",
        other: "Supports multiple providers via API keys, local models, or CLI logins.",
      },
      {
        dimension: "Browser workflow",
        clots:
          "Every bot gets a persistent Chrome profile with live preview, one-click human takeover, and domain-scoped login sharing between project bots.",
        other: "Browser tools and plugins configured through the gateway and skills ecosystem.",
      },
      {
        dimension: "Developer & team UX",
        clots:
          "Projects bound to local repo folders, built-in GitHub PR review window, parallel clones, and 7 shipped role templates.",
        other:
          "Granular tool policy profiles, multi-agent routing, and a large community skill ecosystem.",
      },
      {
        dimension: "Setup",
        clots:
          "One DMG or AppImage on desktop, or clots up for a 24/7 server with a built-in Tailscale sidecar.",
        other: "CLI onboarding (openclaw onboard) plus channel and gateway configuration.",
      },
    ],
    chooseClots: [
      "You live in Claude Code and want an opinionated, purpose-built app rather than configuring chat bridges and bot tokens.",
      "You want first-class visual workflows: live browser takeover for logins/captchas, interactive approval cards, and inline GitHub PR reviews.",
      "You want every bot to inherit your existing ~/.claude setup and run on your Claude subscription with zero API key billing.",
    ],
    chooseOther: [
      "Your main requirement is messaging your agent inside WhatsApp, Telegram, Discord, iMessage, or Slack.",
      "You want to mix non-Claude providers (OpenAI, Gemini, local models) or rely on OpenClaw's large multi-channel plugin ecosystem.",
    ],
    faq: [
      {
        question: "Does Clots connect to Telegram or WhatsApp like OpenClaw?",
        answer:
          "No. Clots uses its own Mac and Linux desktop app (with a mobile app coming soon) over Tailscale, built specifically for rich Claude Code interactions like tool traces, approval cards, live browser takeover, and PR diffs.",
      },
      {
        question: "Can I run Clots on the same Linux VPS I use for self-hosted tools?",
        answer:
          "Yes. Run clots up on Linux x64 or arm64 to install a systemd user service and expose it privately over your Tailscale network.",
      },
    ],
  },
  {
    slug: "hermes",
    competitor: "Hermes Agent",
    title: "Clots vs Hermes Agent",
    headline: "Native Claude Code app vs model-agnostic autonomous runtime",
    tldr: "Both Clots and Nous Research's Hermes Agent run persistent, self-hosted bots with memory, skills, and scheduled tasks. Clots focuses deeply on Claude Code's native runtime and a visual desktop workspace (with a mobile app coming soon), including live Chrome takeover and PR reviews, while Hermes focuses on model-agnostic portability, messaging gateways, and an automated self-improving memory loop.",
    description:
      "Compare Clots and Nous Research's Hermes Agent: native Claude Code subscription app with live browser takeover vs model-agnostic CLI and messaging agent runtime.",
    keywords: [
      "Clots vs Hermes Agent",
      "Hermes Agent alternative",
      "Hermes Agent vs Clots",
      "Claude Code agent desktop app",
    ],
    clot: { shape: "grape", color: "green", mood: "idle" },
    rows: [
      {
        dimension: "Agent runtime",
        clots:
          "Native Claude Code sessions via the official Claude Agent SDK, inheriting ~/.claude skills, plugins, MCP servers, connectors, and auto permission mode.",
        other:
          "Custom model-agnostic agent harness supporting Nous Portal, Anthropic, OpenAI, Gemini, OpenRouter, and local Ollama/vLLM endpoints.",
      },
      {
        dimension: "Interface",
        clots:
          "Mac and Linux desktop app (mobile app coming soon) with project sidebars, multi-server view, and an inline PR review window.",
        other:
          "Terminal/CLI, messaging gateways (Telegram, Discord, Slack, Signal, Matrix, and more), and a desktop app.",
      },
      {
        dimension: "Browser interaction",
        clots:
          "Persistent Chrome profile per bot with live screen preview in the details pane, one-click human takeover, and project login sharing.",
        other: "Local or cloud Chromium browser automation via built-in browser tools.",
      },
      {
        dimension: "Memory & skills",
        clots:
          "Isolated per-bot Claude Code memory on disk plus editable private SKILL.md plugins that both you and the bot can update live.",
        other:
          "Cross-session MEMORY.md / USER.md with FTS5 search and a periodic self-improving learning loop that extracts reusable skills.",
      },
      {
        dimension: "Automation & delegation",
        clots:
          "Scheduled routines (main thread or clone), project bot-to-bot messaging, and up to 10 nested clones per bot.",
        other: "Built-in cron scheduling and isolated subagent delegation.",
      },
      {
        dimension: "Billing model",
        clots: "Uses your existing Claude subscription login only, with no API keys.",
        other:
          "API keys, local model endpoints, or subscription logins such as ChatGPT, Claude Max, and SuperGrok.",
      },
    ],
    chooseClots: [
      "You specifically want Claude Code's exact behavior, auto permission classifier, connectors, and your Claude subscription with no API keys.",
      "You want a clean visual desktop app on Mac and Linux (with a mobile app coming soon), live browser takeover, and built-in GitHub PR reviews.",
      "You want to manage both local laptop bots and remote VPS bots from one sidebar over Tailscale.",
    ],
    chooseOther: [
      "You want to swap freely across open-weight, local (Ollama/vLLM), OpenAI, Gemini, and Nous models.",
      "You want to drive your agent from messaging apps like Telegram, Discord, or Matrix, or specifically want Hermes's automated memory-curation loop.",
    ],
    faq: [
      {
        question: "Why does Clots only support Claude instead of being model-agnostic like Hermes?",
        answer:
          "Staying strictly on Claude Code and the Claude Agent SDK lets Clots reuse your existing Claude subscription, ~/.claude skills, MCP servers, connectors, session resumption, and auto permission classifier without re-implementing an agent harness from scratch.",
      },
      {
        question: "Are Clots and Hermes Agent both open source?",
        answer:
          "Yes. Both projects are open source under the MIT license and can run on your own hardware.",
      },
    ],
  },
];

/** Looks up a comparison page by slug. */
export function getComparison(slug: string): ComparisonPageData | undefined {
  return COMPARISONS.find((comparison) => comparison.slug === slug);
}
