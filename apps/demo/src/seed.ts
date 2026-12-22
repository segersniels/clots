import type {
  Bot,
  BotId,
  BotSkill,
  Message,
  PendingApproval,
  Project,
  PullRequest,
  Schedule,
} from "@clots/contracts";

import { DEMO_PULL_REQUEST_LINK, makePullRequest } from "./pull-request.ts";
import { nextRunAt } from "./routines.ts";

const MINUTE_MS = 60_000;

/** A bot with the marks that the visitor gives it. */
export interface DemoBot extends Bot {
  readonly unread: boolean;
  readonly pinned: boolean;
  readonly muted: boolean;
}

/** Everything that one visitor sees and changes. It is plain JSON, so the visitor's object can store it. */
export interface DemoState {
  projects: ReadonlyArray<Project>;
  personalIndex: number;
  /** The bots in the order of the bot list. */
  bots: ReadonlyArray<DemoBot>;
  messages: Record<string, ReadonlyArray<Message>>;
  /** The tool call that a bot waits for, by the id of the bot. */
  approvals: Record<string, PendingApproval>;
  skills: Record<string, ReadonlyArray<BotSkill>>;
  schedules: ReadonlyArray<Schedule>;
  pullRequest: PullRequest;
}

/** The bot that waits for an approval when a visitor arrives. */
export const RELEASE_BOT = "demo-release" as BotId;

/** The tool call that the release bot asks for. No command runs: the demo has no shell. */
export const releaseApproval = (): PendingApproval => ({
  id: crypto.randomUUID(),
  toolName: "Bash",
  input: "git tag v2.4.0 && git push origin v2.4.0",
  canAllowAlways: true,
});

/** Builds the demo as a new visitor finds it. `timeZone` is the visitor's, so a routine runs at their 9:00. */
export const makeSeed = (now: number, timeZone: string): DemoState => {
  const bot = (
    id: string,
    name: string,
    color: Bot["color"],
    shape: Bot["shape"],
    projectId: string | null,
    instructions: string,
    changes: Partial<DemoBot> = {},
  ): DemoBot => ({
    id: id as BotId,
    name,
    instructions,
    color,
    shape,
    model: "opus",
    projectId,
    clonedFrom: null,
    createdAt: now - 7 * 24 * 60 * MINUTE_MS,
    unread: false,
    pinned: false,
    muted: false,
    ...changes,
  });

  const lead = bot(
    "demo-lead",
    "Lead",
    "orange",
    "bud",
    "notes",
    "You lead the work on the Notes app. Split the work between the other bots and report to me.",
    { pinned: true },
  );
  const bots = [
    lead,
    bot(
      "demo-engineer",
      "Engineer",
      "blue",
      "bean",
      "notes",
      "You build features and fix bugs in the Notes app. Open a pull request for each change.",
      { unread: true },
    ),
    bot("demo-engineer-2", "Engineer #2", "blue", "bean", "notes", "", {
      clonedFrom: "demo-engineer" as BotId,
    }),
    bot(
      RELEASE_BOT,
      "Release",
      "green",
      "stack",
      "notes",
      "You prepare each release. Ask me before you publish anything.",
    ),
    bot(
      "demo-scout",
      "Scout",
      "purple",
      "twin",
      null,
      "You look things up and send me a short morning brief.",
      { muted: true },
    ),
  ];

  /** Builds a thread from its messages, each with the minutes since it was sent. */
  const thread = (
    botId: string,
    lines: ReadonlyArray<readonly [minutesAgo: number, role: Message["role"], text: string]>,
  ): ReadonlyArray<Message> =>
    lines.map(([minutesAgo, role, text], index) => ({
      id: `${botId}-${index + 1}`,
      botId: botId as BotId,
      sequence: index + 1,
      role,
      text,
      attachments: [],
      steps: [],
      createdAt: now - minutesAgo * MINUTE_MS,
    }));

  return {
    projects: [{ id: "notes", name: "Notes app", directory: "~/code/notes" }],
    personalIndex: 1,
    bots,
    messages: {
      "demo-lead": thread("demo-lead", [
        [
          190,
          "assistant",
          "Welcome to the **clots demo**. Each bot here is an example with scripted answers. No AI model runs.\n\nOn your own computer, clots runs real Claude Code bots.",
        ],
        [64, "user", "What is left before we ship 2.4?"],
        [
          63,
          "assistant",
          "Two things:\n\n1. A review of the search change from @Engineer\n2. Your approval for the release, which @Release waits for",
        ],
      ]),
      "demo-engineer": thread("demo-engineer", [
        [182, "bot", "@Lead: Please add a search field to the notes list, with a test."],
        [
          178,
          "assistant",
          `The search is ready for your review: ${DEMO_PULL_REQUEST_LINK}\n\nSam asked for one small change in \`src/search.ts\`.`,
        ],
      ]),
      "demo-engineer-2": thread("demo-engineer-2", [
        [170, "bot", "@Engineer: Check that the notes list still scrolls well with 1,000 notes."],
        [161, "assistant", "It does. The list draws only the rows on the screen."],
      ]),
      [RELEASE_BOT]: thread(RELEASE_BOT, [
        [12, "user", "Prepare the 2.4 release."],
        [
          10,
          "assistant",
          "The release notes are ready. I need your approval to publish the tag, so I wait for you below.",
        ],
      ]),
      "demo-scout": thread("demo-scout", [
        [1500, "user", "Find a place for a team lunch on Friday."],
        [
          1496,
          "assistant",
          "Three good places near the office:\n\n- **Green Table**: quiet, good for eight people\n- **Noodle Bar**: fast and cheap\n- **The Harbor**: outside, if the weather is good",
        ],
      ]),
    },
    approvals: { [RELEASE_BOT]: releaseApproval() },
    skills: {
      "demo-engineer": [
        {
          name: "open-pr",
          description: "Use when a change is ready for review.",
          body: "1. Run the tests.\n2. Write a short summary of the change.\n3. Open the pull request.",
        },
      ],
    },
    schedules: [
      {
        id: "demo-brief",
        botId: "demo-scout" as BotId,
        place: "here",
        runnerId: null,
        cron: "0 9 * * *",
        prompt: "Send me a short brief of today's plans and the weather.",
        paused: false,
        nextRunAt: nextRunAt("0 9 * * *", now, timeZone) ?? now,
      },
    ],
    pullRequest: makePullRequest(now),
  };
};
