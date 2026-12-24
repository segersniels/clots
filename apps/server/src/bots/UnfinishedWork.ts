import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";

/** What a bot still had to do. The database keeps it, so the next server can let the bot go on after a restart. */
export interface UnfinishedWork {
  /** Whether a turn was running. */
  readonly turn: boolean;
  /** The ids of the messages that reached the bot during that turn. Claude may not have read the last of them. */
  readonly messages: ReadonlyArray<string>;
  /** The work that ran in the background, such as a subagent or a monitor. */
  readonly tasks: ReadonlyArray<string>;
  /** The wake-ups that the bot scheduled inside its session. */
  readonly wakeUps: ReadonlyArray<string>;
  /** How many restarts in a row cut this work off. */
  readonly restarts: number;
}

/** How many restarts in a row a bot continues after. Work that takes the server down with it must not start forever. */
export const MAX_CONTINUED_RESTARTS = 3;

/** The most lines that one list in the note holds, so that the note stays short. */
const MAX_LISTED = 10;

/** The most characters of one line in a list. */
const MAX_LINE_LENGTH = 200;

const listed = (entries: ReadonlyArray<string>) => {
  const lines = entries
    .slice(0, MAX_LISTED)
    .map((entry) => `- ${entry.replaceAll(/\s+/g, " ").slice(0, MAX_LINE_LENGTH)}`);
  const omitted = entries.length - lines.length;

  return [...lines, ...(omitted > 0 ? [`- and ${omitted} more`] : [])].join("\n");
};

/** Checks whether a transcript entry is the last message of a turn that finished on its own. */
export const endsTurn = (entry: SDKMessage | undefined) =>
  entry?.type === "assistant" && entry.message.stop_reason === "end_turn";

/**
 * Builds the prompt that lets a bot continue after a server restart. `quotes` holds the messages
 * that reached the bot during the turn that the restart cut off.
 */
export const continuationPrompt = (
  work: Pick<UnfinishedWork, "turn" | "tasks" | "wakeUps">,
  quotes: ReadonlyArray<string>,
) =>
  [
    "(This note comes from clots, not from the operator.) The clots server restarted, for example for an update, and your session stopped with it.",
    work.turn
      ? "The restart cut your turn off. Continue that work now. A step that ran at that moment can be half done, so check what it completed before you do it again."
      : "",
    work.turn && quotes.length > 0
      ? `These messages reached you during that turn. You may not have read the last of them.\n\n${quotes.join("\n\n")}`
      : "",
    work.tasks.length > 0
      ? `This background work stopped and does not report back. Check what it completed, and start again what you still need:\n${listed(work.tasks)}`
      : "",
    work.wakeUps.length > 0
      ? `You had scheduled these wake-ups in your session. Check which of them still exist, and schedule again what you still need:\n${listed(work.wakeUps)}`
      : "",
  ]
    .filter((part) => part !== "")
    .join("\n\n");
