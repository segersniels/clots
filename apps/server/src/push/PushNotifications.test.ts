import { botsToNotify, countsInBadge, type BotId, type BotSummary } from "@clots/contracts";
import { afterEach, expect, test } from "bun:test";

import { sendBotNotification } from "./PushNotifications.ts";

const realFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = realFetch;
});

const bot = (id: string, status: BotSummary["status"], turnEndedAt?: number) =>
  ({ id: id as BotId, status, turnEndedAt }) as BotSummary;

const notified = (before: ReadonlyArray<BotSummary>, now: ReadonlyArray<BotSummary>) =>
  botsToNotify(before, now).map((each) => String(each.id));

test("a turn that ended notifies, also when the bot still works in the background or on its next turn", () => {
  const before = [bot("a", "working"), bot("b", "working", 1), bot("c", "idle", 1)];
  const now = [bot("a", "idle", 2), bot("b", "working", 2), bot("c", "idle", 1)];

  expect(notified(before, now)).toEqual(["a", "b"]);
});

test("a bot notifies once when it starts to wait for the operator", () => {
  const working = [bot("a", "working")];
  const waiting = [bot("a", "waiting")];

  expect(notified(working, waiting)).toEqual(["a"]);
  expect(notified(waiting, waiting)).toEqual([]);
  expect(notified(waiting, working)).toEqual([]);
});

test("a muted bot notifies when it starts to wait, not when a turn ends", () => {
  const muted = (status: BotSummary["status"], turnEndedAt?: number) => ({
    ...bot("a", status, turnEndedAt),
    muted: true,
  });

  expect(notified([muted("working")], [muted("idle", 1)])).toEqual([]);
  expect(notified([muted("working")], [muted("waiting")])).toEqual(["a"]);
});

test("a new bot and a server restart notify nobody", () => {
  expect(notified([], [bot("a", "idle", 1), bot("b", "waiting")])).toEqual([]);
  expect(notified([bot("a", "idle", 1)], [bot("a", "idle")])).toEqual([]);
});

test("the badge counts a bot that waits for the operator, also when it is read", () => {
  const read = (status: BotSummary["status"], unread = false) => ({ ...bot("a", status), unread });

  expect(countsInBadge(read("waiting"))).toBe(true);
  expect(countsInBadge(read("idle", true))).toBe(true);
  expect(countsInBadge(read("working"))).toBe(false);
  expect(countsInBadge(read("idle"))).toBe(false);
});

test("sends one shared message payload for multiple devices and returns unregistered tokens", async () => {
  let sentBody: unknown;
  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
    sentBody = JSON.parse(String(init?.body));

    return Response.json({
      data: [{ status: "ok" }, { status: "error", details: { error: "DeviceNotRegistered" } }],
    });
  }) as typeof fetch;

  const summary = {
    id: "bot-1" as BotId,
    name: "Inbox",
    statusLine: "Finished triaging mail",
  } as BotSummary;

  const gone = await sendBotNotification(["token-1", "token-2"], summary, 3);

  expect(sentBody).toEqual([
    {
      to: ["token-1", "token-2"],
      title: "Inbox",
      body: "Finished triaging mail",
      sound: "default",
      badge: 3,
      data: { botId: "bot-1" },
      collapseId: "bot-1",
      tag: "bot-1",
    },
  ]);
  expect(gone).toEqual(["token-2"]);
});

test("keeps a single string recipient when notifying one device", async () => {
  let sentBody: unknown;
  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
    sentBody = JSON.parse(String(init?.body));

    return Response.json({ data: [{ status: "ok" }] });
  }) as typeof fetch;

  const summary = {
    id: "bot-1" as BotId,
    name: "Inbox",
    statusLine: "Waiting for approval",
  } as BotSummary;

  const gone = await sendBotNotification(["token-1"], summary, 1);

  expect(sentBody).toEqual([
    {
      to: "token-1",
      title: "Inbox",
      body: "Waiting for approval",
      sound: "default",
      badge: 1,
      data: { botId: "bot-1" },
      collapseId: "bot-1",
      tag: "bot-1",
    },
  ]);
  expect(gone).toEqual([]);
});
