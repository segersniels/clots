import { makeStore } from "@clots/client-runtime";
import type { BotId } from "@clots/contracts";

import { client } from "./client.ts";
import { createSentMessagesStore } from "./lib/sent-previews.ts";

export type { SentFile, SentMessage } from "./lib/sent-previews.ts";

/**
 * Keeps sent messages until the server has stored them and their local image previews unmount or
 * evict. Living outside the thread view lets an in-flight upload survive switching bots and back.
 */
const store = createSentMessagesStore();

export const sentMessages = store.sentMessages;
export const addSentMessage = store.addSentMessage;
export const dropSentMessage = store.dropSentMessage;
export const retainSentPreviews = store.retainSentPreviews;

/**
 * The ids of the messages that the operator sent while the bot was in the middle of a turn. The bot
 * takes such a message at its next step. The store above forgets a message once the server has it,
 * which can be before that step.
 */
export const sentMidTurn = makeStore<ReadonlySet<string>>(new Set());

/** Marks a message as sent in the middle of a turn. */
export const markSentMidTurn = (id: string) => sentMidTurn.set((ids) => new Set([...ids, id]));

/** Marks a sent message as stored as soon as the thread has the server's copy. */
export const confirmSentMessage = (botId: BotId, id: string) => {
  const thread = client.thread(botId);

  const check = () => {
    if (!thread.get().messages.some((message) => message.id === id)) {
      return;
    }

    stopWatching();
    store.markSentMessageStored(id);
  };

  const stopWatching = thread.subscribe(check);
  check();
};
