import { makeStore } from "@clots/client-runtime";
import type { BotId } from "@clots/contracts";

/** Maximum number of confirmed sent messages that keep local blob previews in memory before oldest ones evict. */
export const MAX_STORED_PREVIEWS = 24;

/** A file of a message that the operator sent. An image keeps its local `previewUrl` until the message unmounts or evicts. */
export interface SentFile {
  readonly name: string;
  readonly mediaType: string;
  readonly size: number;
  readonly previewUrl: string | undefined;
}

/**
 * A message that the operator sent. The thread shows it at once, after the server's messages, and
 * keeps its local image previews after the server confirms it so the browser does not re-download
 * images it just uploaded.
 */
export interface SentMessage {
  readonly id: string;
  readonly botId: BotId;
  readonly text: string;
  readonly createdAt: number;
  readonly files: ReadonlyArray<SentFile>;
  /** Is `true` when the thread has the server's copy. Only local image previews still on screen keep the message here. */
  readonly stored: boolean;
}

/** Returns `true` when any file of the message still holds a local object URL preview. */
const hasPreview = (message: SentMessage) =>
  message.files.some((file) => file.previewUrl !== undefined);

/** Revokes every local object URL preview held by a message. */
const revokePreviewsOf = (message: SentMessage, revoke: (url: string) => void) => {
  for (const file of message.files) {
    if (file.previewUrl !== undefined) {
      revoke(file.previewUrl);
    }
  }
};

/**
 * Creates the in-memory store for sent messages and their local image preview URLs.
 * Keeps previews alive without forcing a server re-download, and revokes blob URLs only when a
 * stored message unmounts or when stored previews exceed `maxStoredPreviews`.
 */
export function createSentMessagesStore({
  maxStoredPreviews = MAX_STORED_PREVIEWS,
  revoke = (url: string) => URL.revokeObjectURL(url),
}: {
  maxStoredPreviews?: number;
  revoke?: (url: string) => void;
} = {}) {
  const store = makeStore<ReadonlyArray<SentMessage>>([]);
  const pendingReleases = new Map<string, ReturnType<typeof setTimeout>>();

  /** Drops stored messages without previews and evicts the oldest stored preview entries past the cap. */
  const pruneStored = () => {
    const evicted: Array<SentMessage> = [];

    store.set((messages) => {
      const kept = messages.filter((message) => !message.stored || hasPreview(message));
      const storedWithPreviews = kept.filter((message) => message.stored);
      const excess = storedWithPreviews.length - maxStoredPreviews;

      if (excess <= 0) {
        return kept;
      }

      const evictedIds = new Set(storedWithPreviews.slice(0, excess).map((message) => message.id));

      for (const message of kept) {
        if (evictedIds.has(message.id)) {
          evicted.push(message);
        }
      }

      return kept.filter((message) => !evictedIds.has(message.id));
    });

    for (const message of evicted) {
      revokePreviewsOf(message, revoke);
    }
  };

  /** Records a newly sent message before the server stores it. */
  const addSentMessage = (message: SentMessage) => store.set((messages) => [...messages, message]);

  /** Removes a message whose send failed. Its files go back to the composer, so their previews stay. */
  const dropSentMessage = (id: string) => {
    const pending = pendingReleases.get(id);
    if (pending !== undefined) {
      clearTimeout(pending);
      pendingReleases.delete(id);
    }

    store.set((messages) => messages.filter((message) => message.id !== id));
  };

  /** Marks a sent message as stored on the server, dropping preview-less entries and evicting excess stored previews. */
  const markSentMessageStored = (id: string) => {
    store.set((messages) =>
      messages.map((message) => (message.id === id ? { ...message, stored: true } : message)),
    );
    pruneStored();
  };

  /**
   * Releases and revokes the local preview URLs of a stored sent message. Unconfirmed messages are
   * left untouched so an in-flight upload survives switching bots or returning files on failure.
   */
  const releaseStoredPreviews = (id: string) => {
    const target = store.get().find((message) => message.id === id);

    if (target === undefined || !target.stored) {
      return;
    }

    store.set((messages) => messages.filter((message) => message.id !== id));
    revokePreviewsOf(target, revoke);
  };

  /**
   * Retains a sent message's previews while mounted and schedules revocation on unmount.
   * Deferring release to the next tick lets React StrictMode's dev unmount/remount cancel it.
   */
  const retainSentPreviews = (id: string) => {
    const pending = pendingReleases.get(id);
    if (pending !== undefined) {
      clearTimeout(pending);
      pendingReleases.delete(id);
    }

    return () => {
      const timer = setTimeout(() => {
        pendingReleases.delete(id);
        releaseStoredPreviews(id);
      }, 0);

      pendingReleases.set(id, timer);
    };
  };

  return {
    sentMessages: store,
    addSentMessage,
    dropSentMessage,
    markSentMessageStored,
    releaseStoredPreviews,
    retainSentPreviews,
  };
}
