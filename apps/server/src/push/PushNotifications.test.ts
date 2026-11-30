import type { BotId, BotSummary } from "@clots/contracts";
import { expect, test } from "bun:test";

import { finishedBots, workingBotIds } from "./PushNotifications.ts";

const bot = (id: string, status: BotSummary["status"]) =>
  ({ id: id as BotId, status }) as BotSummary;

test("a bot that worked and is idle now finished, and no other bot did", () => {
  const before = workingBotIds([bot("a", "working"), bot("b", "working"), bot("c", "idle")]);
  const now = [bot("a", "idle"), bot("b", "waiting"), bot("c", "idle"), bot("d", "idle")];

  expect(finishedBots(before, now).map((finished) => finished.id)).toEqual(["a" as BotId]);
});
