import { botsToNotify, type BotId, type BotSummary } from "@clots/contracts";
import { expect, test } from "bun:test";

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

test("a new bot and a server restart notify nobody", () => {
  expect(notified([], [bot("a", "idle", 1), bot("b", "waiting")])).toEqual([]);
  expect(notified([bot("a", "idle", 1)], [bot("a", "idle")])).toEqual([]);
});
