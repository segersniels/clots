import type { BotId, Message } from "@clots/contracts";
import { expect, test } from "bun:test";

import {
  applyThreadEvent,
  emptyThread,
  newestReceipt,
  SEED_MAX_AGE_MS,
  seedThreadState,
  unconfirmedMessages,
} from "./thread.ts";

const message = (sequence: number, role: Message["role"], text: string): Message => ({
  id: `m${sequence}`,
  botId: "bot" as BotId,
  sequence,
  role,
  text,
  attachments: [],
  steps: [],
  createdAt: sequence,
});

test("a replayed message that the client already has does not appear twice", () => {
  const first = applyThreadEvent(emptyThread, {
    _tag: "Message",
    message: message(1, "user", "hi"),
  });
  const replayed = applyThreadEvent(first, { _tag: "Message", message: message(1, "user", "hi") });

  expect(replayed.messages).toHaveLength(1);
  expect(replayed.lastSequence).toBe(1);
});

test("the live state marks the thread as synced", () => {
  const synced = applyThreadEvent(emptyThread, {
    _tag: "Live",
    state: { ...emptyThread.live, status: "working" },
  });

  expect(synced.synced).toBe(true);
  expect(synced.live.status).toBe("working");
});

test("the first live state of a subscription ends its replay, and later messages count as live", () => {
  const live = { _tag: "Live", state: emptyThread.live } as const;
  const subscribed = applyThreadEvent(emptyThread, { _tag: "Subscribed" });
  const replayed = applyThreadEvent(subscribed, {
    _tag: "Message",
    message: message(1, "assistant", "missed"),
  });
  const caughtUp = applyThreadEvent(replayed, live);
  const later = applyThreadEvent(
    applyThreadEvent(caughtUp, { _tag: "Message", message: message(2, "assistant", "new") }),
    live,
  );

  expect(replayed.replayedThrough).toBe(Number.POSITIVE_INFINITY);
  expect(caughtUp.replayedThrough).toBe(1);
  expect(later.replayedThrough).toBe(1);
  expect(applyThreadEvent(later, { _tag: "Subscribed" }).replayedThrough).toBe(
    Number.POSITIVE_INFINITY,
  );
});

test("a sent message shows until the server's copy with its id arrives, and the rest keep their order", () => {
  const sent = [{ id: "m2" }, { id: "s1" }, { id: "s2" }];
  const thread = [message(1, "assistant", "hi"), message(2, "user", "first")];

  expect(unconfirmedMessages(sent, thread)).toEqual([{ id: "s1" }, { id: "s2" }]);
  expect(unconfirmedMessages(sent, [])).toEqual(sent);
});

test("a stored message with the same text as a sent one does not confirm it", () => {
  const sent = [{ id: "s1", text: "first" }];

  expect(unconfirmedMessages(sent, [message(2, "user", "first")])).toEqual(sent);
});

test("seedThreadState populates messages and lastSequence on an unsynced thread without marking it synced", () => {
  const cached = [message(4, "user", "hi"), message(5, "assistant", "hello")];
  const seeded = seedThreadState(emptyThread, "bot" as BotId, cached, 0, 0);

  expect(seeded.messages).toEqual(cached);
  expect(seeded.lastSequence).toBe(5);
  expect(seeded.synced).toBe(false);
});

test("seedThreadState ignores already-synced or non-empty threads", () => {
  const cached = [message(1, "user", "cached")];
  const synced = applyThreadEvent(emptyThread, { _tag: "Live", state: emptyThread.live });
  const withMessage = applyThreadEvent(emptyThread, {
    _tag: "Message",
    message: message(2, "user", "live"),
  });

  expect(seedThreadState(synced, "bot" as BotId, cached, 0, 0)).toBe(synced);
  expect(seedThreadState(withMessage, "bot" as BotId, cached, 0, 0)).toBe(withMessage);
});

test("seedThreadState rejects invalid, non-ascending, or cross-bot cached messages", () => {
  const botId = "bot" as BotId;

  expect(seedThreadState(emptyThread, botId, [], 0, 0)).toBe(emptyThread);
  expect(seedThreadState(emptyThread, botId, [message(0, "user", "zero")], 0, 0)).toBe(emptyThread);
  expect(seedThreadState(emptyThread, botId, [message(-1, "user", "neg")], 0, 0)).toBe(emptyThread);
  expect(seedThreadState(emptyThread, botId, [message(1.5, "user", "float")], 0, 0)).toBe(
    emptyThread,
  );
  expect(
    seedThreadState(
      emptyThread,
      botId,
      [message(2, "user", "a"), message(2, "assistant", "dup")],
      0,
      0,
    ),
  ).toBe(emptyThread);
  expect(
    seedThreadState(
      emptyThread,
      botId,
      [message(3, "user", "a"), message(2, "assistant", "desc")],
      0,
      0,
    ),
  ).toBe(emptyThread);
  expect(
    seedThreadState(emptyThread, "other-bot" as BotId, [message(1, "user", "wrong bot")], 0, 0),
  ).toBe(emptyThread);
});

test("seedThreadState rejects a cache that is too old to resume from", () => {
  const botId = "bot" as BotId;
  const cached = [message(4, "user", "hi"), message(5, "assistant", "hello")];
  const cachedAt = 1_000_000;

  expect(
    seedThreadState(emptyThread, botId, cached, cachedAt, cachedAt + SEED_MAX_AGE_MS).lastSequence,
  ).toBe(5);
  expect(
    seedThreadState(emptyThread, botId, cached, cachedAt, cachedAt + SEED_MAX_AGE_MS + 1),
  ).toBe(emptyThread);
  // A cache without a known time is never current.
  expect(seedThreadState(emptyThread, botId, cached, Number.NaN, cachedAt)).toBe(emptyThread);
});

test("a message goes from sending to seen when the bot was idle", () => {
  const messages = [
    message(1, "user", "old"),
    message(2, "assistant", "a"),
    message(3, "user", "b"),
  ];

  expect(newestReceipt(messages, "idle", new Set(["m3"]), new Set())).toEqual({
    messageId: "m3",
    receipt: "sending",
  });
  expect(newestReceipt(messages, "working", new Set(), new Set())?.receipt).toBe("seen");
});

test("a message that was sent in the middle of a turn stays delivered until the bot goes on after it", () => {
  const sent = [message(1, "user", "a"), message(2, "user", "b")];
  const midTurn = new Set(["m2"]);
  const receipt = (messages: ReadonlyArray<Message>, status: "working" | "idle") =>
    newestReceipt(messages, status, new Set(), midTurn)?.receipt;

  expect(receipt(sent, "working")).toBe("delivered");
  expect(receipt([...sent, message(3, "bot", "from another bot")], "working")).toBe("delivered");
  expect(receipt([...sent, message(3, "trace", "")], "working")).toBe("seen");
  expect(receipt(sent, "idle")).toBe("seen");
});

test("a thread without a message of the operator has no receipt", () => {
  expect(newestReceipt([message(1, "routine", "a")], "idle", new Set(), new Set())).toBeUndefined();
});
