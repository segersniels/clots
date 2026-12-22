import type { Message, TraceStep, TraceStepKind } from "@clots/contracts";

import { DEMO_PULL_REQUEST_LINK } from "./pull-request.ts";

/** A scripted turn: the tool calls that the activity bubble shows, and what the bot says. */
export interface Turn {
  readonly steps: ReadonlyArray<Pick<TraceStep, "title"> & { readonly kind: TraceStepKind }>;
  readonly reply: string;
  /** The bot asks for the approval of the release after its reply. */
  readonly asksApproval?: boolean;
}

/** Says openly that no model answers. Each answer to free text carries it, because it ignores what the text says. */
const DEMO_NOTE =
  "*This is a demo with scripted answers, so I did not read your message like a real bot does.*";

/** The scripted answers to words that a visitor is likely to use, tried in this order. */
const ANSWERS: ReadonlyArray<readonly [words: RegExp, turn: Turn]> = [
  [
    /\b(pull requests?|pr|review|diff|code)\b/i,
    {
      steps: [
        { title: "Reading src/search.ts", kind: "read" },
        { title: "Running the tests", kind: "command" },
      ],
      reply: `The demo has one pull request to try. You can read the diff, comment on a line and approve it: ${DEMO_PULL_REQUEST_LINK}`,
    },
  ],
  [
    /\b(approv\w*|release|publish|deploy|ship)\b/i,
    {
      steps: [{ title: "Checking the release notes", kind: "read" }],
      reply:
        "I can publish the release now. A bot asks you before it runs a command like this one. In this demo, nothing runs.",
      asksApproval: true,
    },
  ],
  [
    /\b(routines?|schedule|every (day|morning|week)|remind\w*)\b/i,
    {
      steps: [{ title: "Looking at the routines", kind: "tool" }],
      reply:
        "A routine sends a bot the same task on a schedule. Open @Scout, tap its name and scroll to **Routines** to see one, or add your own.",
    },
  ],
  [
    /\b(hi|hello|hey|help|what can you do)\b/i,
    {
      steps: [],
      reply:
        "Hello! This is the clots demo, with scripted answers. Try one of these:\n\n- Ask me for a **pull request**\n- Ask me to **publish** the release\n- Hold a message to **reply** to it\n- Tap my name to change my look, my model or my instructions",
    },
  ],
];

/** The answers to any other text, one after the other. */
const OTHER_ANSWERS: ReadonlyArray<Turn> = [
  {
    steps: [
      { title: "Reading the project notes", kind: "read" },
      { title: "Searching the web", kind: "web" },
    ],
    reply: `A real bot would now work on this on your computer, and you would see each step above.\n\n${DEMO_NOTE}`,
  },
  {
    steps: [
      { title: "Searching the code", kind: "search" },
      { title: "Editing src/NotesList.tsx", kind: "edit" },
      { title: "Running the tests", kind: "command" },
    ],
    reply: `Done. In a real project, I would show you the change as a pull request.\n\n${DEMO_NOTE}`,
  },
  {
    steps: [{ title: "Thinking about the plan", kind: "tool" }],
    reply: `Say "pull request", "publish" or "routine", and I show you that part of clots.\n\n${DEMO_NOTE}`,
  },
];

/** Picks the scripted turn for a message. `answered` counts the earlier answers of the bot, so the general ones alternate. */
export const turnFor = (message: Message, answered: number): Turn => {
  if (message.role === "routine") {
    return {
      steps: [{ title: "Checking the calendar", kind: "tool" }],
      reply:
        "Your brief, from the clots demo:\n\n- **10:00** Design review\n- **14:00** Release of Notes 2.4\n- Dry all day, 9 °C",
    };
  }

  const [file] = message.attachments;
  if (file !== undefined) {
    return {
      steps: [{ title: `Reading ${file.name}`, kind: "read" }],
      reply: `I got **${file.name}**. A real bot can read and use it. The demo keeps it only for your visit.`,
    };
  }

  const known = ANSWERS.find(([words]) => words.test(message.text));

  return known?.[1] ?? OTHER_ANSWERS[answered % OTHER_ANSWERS.length]!;
};
