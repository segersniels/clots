import {
  botMessageParts,
  plainLine,
  type Message,
  type MessageRole,
  type ReplyTarget,
} from "@clots/contracts";

import { formatDuration } from "./time.ts";

export { botMessageParts, replyTargetOf, type BotMessageParts } from "@clots/contracts";

/** A new time label shows when this much time passed since the previous message. */
const TIME_LABEL_GAP_MS = 30 * 60 * 1000;

/** The label above a message on the operator's side that the operator did not type. */
export const SENDER_LABELS: Partial<Record<MessageRole, string>> = {
  routine: "Routine",
  bot: "Bot message",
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

/** The most characters of the original message that the line above a reply shows. */
const REPLY_QUOTE_LENGTH = 24;

/**
 * Builds the text of the line above a reply: the start of the original message as plain text in
 * quotation marks. A long message ends after a whole word, with the ellipsis outside the marks.
 */
export const replyQuote = ({ text }: ReplyTarget) => {
  // The fence of a code block and the mark of a list item are no words of the message.
  const words = plainLine(text.replaceAll(/^\s*(?:```.*|[-+*]\s+)/gm, ""));
  if (words.length <= REPLY_QUOTE_LENGTH) {
    return `"${words}"`;
  }

  // One character more shows whether the last word ends exactly at the limit.
  const lastSpace = words.slice(0, REPLY_QUOTE_LENGTH + 1).lastIndexOf(" ");
  const start = words.slice(0, lastSpace > 0 ? lastSpace : REPLY_QUOTE_LENGTH);

  return `"${start.replace(/[\s\p{P}]+$/u, "")}"…`;
};
