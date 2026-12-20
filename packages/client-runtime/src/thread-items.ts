import type { Message, MessageRole } from "@clots/contracts";

import { formatDuration } from "./time.ts";

/** A new time label shows when this much time passed since the previous message. */
const TIME_LABEL_GAP_MS = 30 * 60 * 1000;

/** The label above a message on the operator's side that the operator did not type. */
export const SENDER_LABELS: Partial<Record<MessageRole, string>> = {
  routine: "Routine",
  bot: "Bot message",
};

/** The sender of a message from another bot, and its text without the sender. */
export interface BotMessageParts {
  readonly name: string;
  /** The server of a bot on a linked server. A bot on this server has none. */
  readonly server: string | undefined;
  readonly text: string;
}

/**
 * Splits a message from another bot into its sender and its text. The server writes the sender as
 * "@Name: " or "@Name (on Server): " before the text, so that the receiving bot knows who wrote.
 */
export const botMessageParts = (text: string): BotMessageParts | null => {
  const match = /^@(.+?)(?: \(on (.+?)\))?: ([\s\S]*)$/.exec(text);
  if (match === null) {
    return null;
  }

  return { name: match[1]!, server: match[2], text: match[3]! };
};

/**
 * Names who wrote a message, so that a change of sender gets more room above it. Another bot is a
 * sender of its own, apart from this bot and from the operator.
 */
export const messageSender = (message: Message) => {
  if (message.role === "assistant" || message.role === "trace") {
    return "this bot";
  }

  if (message.role === "bot") {
    return `@${botMessageParts(message.text)?.name}`;
  }

  return "operator";
};

/** Checks whether a message shows a time label above it. `previous` is the message above it in the thread. */
export const showsTimeLabel = (message: Message, previous: Message | undefined) =>
  previous === undefined || message.createdAt - previous.createdAt > TIME_LABEL_GAP_MS;

/** Builds the title of a trace, such as "Worked for 2m 5s". The work started at the message above the trace. */
export const workedForTitle = (trace: Message, previous: Message | undefined) =>
  `Worked for ${formatDuration(trace.createdAt - (previous?.createdAt ?? trace.createdAt))}`;
