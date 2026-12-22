import type { Message } from "@clots/contracts";
import { expect, test } from "bun:test";

import {
  botMessageParts,
  messageSender,
  replyQuote,
  replyTargetOf,
  showsTimeLabel,
  workedForTitle,
} from "./thread-items.ts";

const MINUTE_MS = 60 * 1000;

/** Builds a message with only the time, which is all that the helpers read. */
const at = (createdAt: number) => ({ createdAt }) as Message;

test("a time label shows above the first message and after more than 30 minutes", () => {
  expect(showsTimeLabel(at(0), undefined)).toBe(true);
  expect(showsTimeLabel(at(30 * MINUTE_MS), at(0))).toBe(false);
  expect(showsTimeLabel(at(30 * MINUTE_MS + 1), at(0))).toBe(true);
});

test("a trace tells how long the bot worked since the message above it", () => {
  expect(workedForTitle(at(125_000), at(0))).toBe("Worked for 2m 5s");
  expect(workedForTitle(at(125_000), undefined)).toBe("Worked for 1s");
});

test("a message from another bot splits into its sender and its text", () => {
  expect(botMessageParts("@Apple Engineer: Done: it works.\n\nSee @Bob.")).toEqual({
    name: "Apple Engineer",
    server: undefined,
    text: "Done: it works.\n\nSee @Bob.",
  });
  expect(botMessageParts("@Designer (on Mac mini): Approved.")).toEqual({
    name: "Designer",
    server: "Mac mini",
    text: "Approved.",
  });
  expect(botMessageParts("Hello there")).toBeNull();
});

test("each other bot is a sender of its own, apart from this bot and the operator", () => {
  const from = (role: Message["role"], text = "") => ({ role, text }) as Message;

  expect(messageSender(from("assistant"))).toBe("this bot");
  expect(messageSender(from("trace"))).toBe("this bot");
  expect(messageSender(from("user"))).toBe("operator");
  expect(messageSender(from("routine"))).toBe("operator");
  expect(messageSender(from("bot", "@Designer: Approved."))).toBe("@Designer");
  expect(messageSender(from("bot", "@Engineer (on Mac mini): Done."))).toBe("@Engineer");
});

/** Gives the line above a reply to a message with this text. */
const quoteOf = (text: string) => replyQuote({ id: "m", text });

test("the line above a reply quotes whole words, at most 24 characters, without end punctuation", () => {
  expect(quoteOf("I would wait an hour, then try again.")).toBe('"I would wait an hour"…');
  expect(quoteOf("Yes, that works.")).toBe('"Yes, that works."');
  expect(quoteOf("exactly twenty four char")).toBe('"exactly twenty four char"');
  expect(quoteOf("exactly twenty four char more")).toBe('"exactly twenty four char"…');
  expect(quoteOf("Screenshot-2026-12-22-at-10.30.png")).toBe('"Screenshot-2026-12-22-at"…');
});

test("the line above a reply shows plain text on one line", () => {
  expect(quoteOf("## Done\n\nI **fixed** `it`.")).toBe('"Done I fixed it."');
  expect(quoteOf("- [One](https://a.b)\n- two")).toBe('"One two"');
  expect(quoteOf("```ts\nrun();\n```")).toBe('"run();"');
});

test("a reply target leaves out the sender of a bot message, and names the file of a message without text", () => {
  const message = { id: "m", role: "user", text: "", attachments: [] } as const;
  const file = { id: "f", name: "plan.pdf", mediaType: "application/pdf", size: 1 };

  expect(replyTargetOf({ ...message, role: "bot", text: "@Bob (on mbp): Ready" }).text).toBe(
    "Ready",
  );
  expect(replyTargetOf({ ...message, text: "@Bob: is he ready?" }).text).toBe("@Bob: is he ready?");
  expect(replyTargetOf({ ...message, attachments: [file] }).text).toBe("plan.pdf");
});
