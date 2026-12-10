import type { BotId } from "@clots/contracts";
import { describe, expect, test } from "bun:test";

import { markCreatedBot, takeCreatedBot } from "./src/lib/created-bot.ts";
import { createSentMessagesStore, type SentMessage } from "./src/lib/sent-previews.ts";

const BOT_ID = "bot-1" as BotId;

const imageMessage = (id: string, previewUrl?: string): SentMessage => ({
  id,
  botId: BOT_ID,
  text: "",
  createdAt: 1000,
  files: [
    {
      name: `${id}.png`,
      mediaType: "image/png",
      size: 12_345,
      previewUrl,
    },
  ],
  stored: false,
});

describe("createSentMessagesStore", () => {
  test("keeps local image previews after confirmation without revoking them", () => {
    const revoked: Array<string> = [];
    const store = createSentMessagesStore({ revoke: (url) => revoked.push(url) });

    store.addSentMessage(imageMessage("m1", "blob:m1"));
    store.markSentMessageStored("m1");

    expect(revoked).toEqual([]);
    expect(store.sentMessages.get()).toHaveLength(1);
    expect(store.sentMessages.get()[0]?.stored).toBe(true);
    expect(store.sentMessages.get()[0]?.files[0]?.previewUrl).toBe("blob:m1");
  });

  test("drops confirmed messages that hold no image previews", () => {
    const revoked: Array<string> = [];
    const store = createSentMessagesStore({ revoke: (url) => revoked.push(url) });

    store.addSentMessage(imageMessage("m1", undefined));
    store.markSentMessageStored("m1");

    expect(revoked).toEqual([]);
    expect(store.sentMessages.get()).toEqual([]);
  });

  test("releases stored previews on demand but preserves unconfirmed uploads", () => {
    const revoked: Array<string> = [];
    const store = createSentMessagesStore({ revoke: (url) => revoked.push(url) });

    store.addSentMessage(imageMessage("in-flight", "blob:in-flight"));
    store.addSentMessage(imageMessage("stored", "blob:stored"));
    store.markSentMessageStored("stored");

    store.releaseStoredPreviews("in-flight");
    store.releaseStoredPreviews("stored");

    expect(revoked).toEqual(["blob:stored"]);
    expect(store.sentMessages.get().map((message) => message.id)).toEqual(["in-flight"]);
  });

  test("retainSentPreviews survives StrictMode unmount/remount and revokes on real unmount", async () => {
    const revoked: Array<string> = [];
    const store = createSentMessagesStore({ revoke: (url) => revoked.push(url) });

    store.addSentMessage(imageMessage("m1", "blob:m1"));
    store.markSentMessageStored("m1");

    // Simulates React StrictMode mount -> unmount -> synchronous remount.
    const firstUnmount = store.retainSentPreviews("m1");
    firstUnmount();
    const secondUnmount = store.retainSentPreviews("m1");

    await Bun.sleep(10);
    expect(revoked).toEqual([]);
    expect(store.sentMessages.get()).toHaveLength(1);

    // Real unmount releases and revokes the stored preview on the next tick.
    secondUnmount();
    await Bun.sleep(10);
    expect(revoked).toEqual(["blob:m1"]);
    expect(store.sentMessages.get()).toEqual([]);
  });

  test("evicts oldest stored previews past the cap while leaving unconfirmed ones intact", () => {
    const revoked: Array<string> = [];
    const store = createSentMessagesStore({
      maxStoredPreviews: 2,
      revoke: (url) => revoked.push(url),
    });

    store.addSentMessage(imageMessage("m1", "blob:m1"));
    store.addSentMessage(imageMessage("m2", "blob:m2"));
    store.addSentMessage(imageMessage("pending", "blob:pending"));
    store.addSentMessage(imageMessage("m3", "blob:m3"));

    store.markSentMessageStored("m1");
    store.markSentMessageStored("m2");
    store.markSentMessageStored("m3");

    expect(revoked).toEqual(["blob:m1"]);
    expect(store.sentMessages.get().map((message) => message.id)).toEqual(["m2", "pending", "m3"]);
  });

  test("dropSentMessage removes failed send without revoking previews", async () => {
    const revoked: Array<string> = [];
    const store = createSentMessagesStore({ revoke: (url) => revoked.push(url) });

    store.addSentMessage(imageMessage("m1", "blob:m1"));
    const unmount = store.retainSentPreviews("m1");
    unmount();
    store.dropSentMessage("m1");

    await Bun.sleep(10);
    expect(revoked).toEqual([]);
    expect(store.sentMessages.get()).toEqual([]);
  });
});

describe("created-bot", () => {
  test("consumes the marked bot id once and ignores other ids", () => {
    const other = "bot-2" as BotId;
    markCreatedBot(BOT_ID);

    expect(takeCreatedBot(other)).toBe(false);
    expect(takeCreatedBot(BOT_ID)).toBe(true);
    expect(takeCreatedBot(BOT_ID)).toBe(false);
  });
});
