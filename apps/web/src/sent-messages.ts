import type { BotId } from "@clots/contracts";

import { client } from "./client.ts";
import { createSentMessagesStore } from "./lib/sent-previews.ts";

export { MAX_STORED_PREVIEWS, type SentFile, type SentMessage } from "./lib/sent-previews.ts";

/**
 * Keeps sent messages until the server has stored them and their local image previews unmount or
 * evict. Living outside the thread view lets an in-flight upload survive switching bots and back.
 */
const store = createSentMessagesStore();

export const sentMessages = store.sentMessages;
export const addSentMessage = store.addSentMessage;
export const dropSentMessage = store.dropSentMessage;
export const releaseStoredPreviews = store.releaseStoredPreviews;
export const retainSentPreviews = store.retainSentPreviews;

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
