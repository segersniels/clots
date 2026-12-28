import fs from "node:fs";
import path from "node:path";

import { parseMarkdown, type ParsedMarkdown } from "@/lib/markdown";

/** Lists the groups of the documentation, in the order that the navigation shows them. */
export const DOC_GROUPS = ["Start here", "Reference"] as const;

/** Describes a documentation page generated from a Markdown file in `docs/`. */
export interface DocEntry {
  slug: string;
  file: string;
  group: (typeof DOC_GROUPS)[number];
  title: string;
  shortTitle: string;
  description: string;
  keywords: string[];
}

/** Ordered list of documentation pages published under `/docs/<slug>`. */
export const DOC_ENTRIES: ReadonlyArray<DocEntry> = [
  {
    slug: "getting-started",
    file: "getting-started.md",
    group: "Start here",
    title: "Getting started",
    shortTitle: "Getting started",
    description:
      "Create your first Claude Code bot, organize projects, add private skills, schedule routines, take over a bot's live Chrome browser, and use keyboard shortcuts.",
    keywords: [
      "Clots getting started",
      "Claude Code bots tutorial",
      "bot skills",
      "scheduled routines",
      "live browser takeover",
    ],
  },
  {
    slug: "desktop",
    file: "desktop.md",
    group: "Start here",
    title: "Desktop app",
    shortTitle: "Desktop app",
    description:
      "Install the Clots desktop app on Apple Silicon macOS or Linux AppImage, choose local or remote bots on first launch, manage updates, and configure notifications.",
    keywords: [
      "Clots macOS app",
      "Clots Linux AppImage",
      "Claude Code desktop app",
      "Claude Code GUI",
    ],
  },
  {
    slug: "install",
    file: "install.md",
    group: "Start here",
    title: "Running a server",
    shortTitle: "Running a server",
    description:
      "Run always-on Claude Code bots 24/7 on Linux or macOS using the clots CLI, systemd or launchd background service, and your existing Claude subscription.",
    keywords: [
      "always-on Claude Code server",
      "run Claude Code on VPS",
      "clots CLI",
      "Claude Code systemd",
    ],
  },
  {
    slug: "remote-access",
    file: "remote-access.md",
    group: "Start here",
    title: "Remote access with Tailscale",
    shortTitle: "Remote access",
    description:
      "Connect the Clots desktop app (and mobile app, coming soon) to your local or VPS server over a private Tailscale network with zero open ports or hosted accounts.",
    keywords: [
      "Claude Code remote access",
      "Tailscale tsnet",
      "Claude Code on phone",
      "private AI server",
    ],
  },
  {
    slug: "keep-claude-code-running",
    file: "keep-claude-code-running.md",
    group: "Start here",
    title: "How to keep Claude Code running 24/7",
    shortTitle: "Keep Claude Code running",
    description:
      "Keep Claude Code running after you close the terminal: tmux, background sessions, cron with claude -p, cloud scheduled tasks, or always-on bots.",
    keywords: [
      "keep Claude Code running",
      "Claude Code 24/7",
      "always-on Claude Code",
      "Claude Code cron",
      "Claude Code tmux",
    ],
  },
  {
    slug: "config",
    file: "config.md",
    group: "Reference",
    title: "Configuration",
    shortTitle: "Configuration",
    description:
      "Configure Clots environment variables, data directory layout (~/.clots), multiple Claude accounts, inherited Claude Code settings, and auto permission approvals.",
    keywords: [
      "CLOTS_HOME",
      "CLAUDE_CONFIG_DIR",
      "Claude Code auto permissions",
      "clots configuration",
    ],
  },
  {
    slug: "architecture",
    file: "architecture.md",
    group: "Reference",
    title: "Architecture",
    shortTitle: "Architecture",
    description:
      "How the Clots server, Claude Agent SDK sessions, SQLite thread streams, in-process MCP tools, bot Chrome browser proxy, Tailscale sidecar, and clients fit together.",
    keywords: [
      "Claude Agent SDK architecture",
      "Effect TypeScript RPC",
      "SQLite FTS5",
      "clots architecture",
    ],
  },
  {
    slug: "contributing",
    file: "contributing.md",
    group: "Reference",
    title: "Contributing",
    shortTitle: "Contributing",
    description:
      "Set up Clots locally with Bun and Turborepo, isolate dev data safely from your real bots, run quality checks, and follow project conventions.",
    keywords: ["clots contributing", "open source Claude Code", "clots development"],
  },
];

/** Resolves the repository `docs/` directory whether Next or Bun runs from repo root or `apps/website`. */
function resolveDocsDir(): string {
  const candidates = [
    path.resolve(process.cwd(), "../../docs"),
    path.resolve(process.cwd(), "docs"),
  ];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  return candidates[0]!;
}

/** Finds the metadata record for a documentation slug. */
export function getDocEntry(slug: string): DocEntry | undefined {
  return DOC_ENTRIES.find((entry) => entry.slug === slug);
}

/** Loads and parses a documentation Markdown file by slug. */
export function loadDoc(slug: string): { entry: DocEntry; parsed: ParsedMarkdown } | undefined {
  const entry = getDocEntry(slug);

  if (!entry) {
    return undefined;
  }

  const filePath = path.join(resolveDocsDir(), entry.file);
  const source = fs.readFileSync(filePath, "utf8");
  const parsed = parseMarkdown(source);

  return { entry, parsed };
}

/** Returns the previous and next documentation pages in reading order. */
export function getAdjacentDocs(slug: string): {
  previous?: DocEntry | undefined;
  next?: DocEntry | undefined;
} {
  const index = DOC_ENTRIES.findIndex((entry) => entry.slug === slug);

  if (index === -1) {
    return {};
  }

  return {
    previous: index > 0 ? DOC_ENTRIES[index - 1] : undefined,
    next: index < DOC_ENTRIES.length - 1 ? DOC_ENTRIES[index + 1] : undefined,
  };
}
