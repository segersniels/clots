import type { Message, ReplyTarget } from "./domain.ts";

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

/** The most characters of the original that a reply carries. A client shows only its first words. */
const REPLY_TEXT_LENGTH = 300;

/**
 * Builds the reply target for a reply to a message: the start of its text without the sender that a
 * message from another bot begins with, or the name of the first file of a message with only files.
 */
export const replyTargetOf = (
  message: Pick<Message, "id" | "role" | "text" | "attachments">,
): ReplyTarget => {
  const parts = message.role === "bot" ? botMessageParts(message.text) : null;
  const text = parts?.text ?? message.text;

  return {
    id: message.id,
    text: (text.trim() === "" ? (message.attachments[0]?.name ?? "") : text).slice(
      0,
      REPLY_TEXT_LENGTH,
    ),
  };
};

/** Matches the path in the text of a lines chip, such as `#12 src/app/a.ts:30`, up to its file name. */
const CHIP_PATH = /^(#\d+ )\S*\/(\S+:\d)/;

/**
 * Turns a message into one line of plain text. A link shows its text, and a lines chip only its file
 * name, as the chip in the thread does. The marks of headings, emphasis, code and quotes go away. An
 * underscore inside a name, such as `send_bot_message`, stays.
 */
export const plainLine = (text: string) =>
  text
    .replaceAll(/\[([^\]]*)\]\([^)\s]*\)/g, (_link, label: string) =>
      label.replace(CHIP_PATH, "$1$2"),
    )
    .replaceAll(/^#+\s+|[*`>]+|(?<!\w)_+|_+(?!\w)/gm, "")
    .replaceAll(/\s+/g, " ")
    .trim();
