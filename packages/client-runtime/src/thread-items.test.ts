import type { Message } from "@clots/contracts";
import { expect, test } from "bun:test";

import { botMessageParts, messageSender, showsTimeLabel, workedForTitle } from "./thread-items.ts";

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
