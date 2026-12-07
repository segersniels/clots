import { makeStore } from "@clots/client-runtime";
import type {
  BotId,
  PullRequest,
  PullRequestRef,
  PullRequestReviewComment,
} from "@clots/contracts";

import { client, useStore } from "./client.ts";

/** What a view knows of a pull request: nothing yet, the pull request, or why it could not load. */
type PullRequestState =
  | { readonly status: "loading" }
  | { readonly status: "loaded"; readonly pull: PullRequest }
  | { readonly status: "failed"; readonly message: string };

/** Holds one store per pull request, so the row and the window of a pull request show the same state. */
const stores = new Map<string, ReturnType<typeof makeStore<PullRequestState>>>();

const keyOf = (ref: PullRequestRef) => `${ref.owner}/${ref.repo}#${ref.number}`;

/** Reads why a call failed: GitHub's own message, or a plain one for a server without the call. */
const messageOf = (error: unknown) =>
  typeof error === "object" &&
  error !== null &&
  "message" in error &&
  typeof error.message === "string"
    ? error.message
    : "This server can not read pull requests yet.";

/** Asks the bot's server for the pull request again, and keeps the shown one while the answer comes. */
export const loadPullRequest = (botId: BotId, ref: PullRequestRef) => {
  const store = storeOf(botId, ref);

  void client.getPullRequest(botId, ref).then(
    (pull) => store.set(() => ({ status: "loaded", pull })),
    (error: unknown) =>
      store.set((current) =>
        current.status === "loaded" ? current : { status: "failed", message: messageOf(error) },
      ),
  );
};

const storeOf = (botId: BotId, ref: PullRequestRef) => {
  const key = keyOf(ref);
  const existing = stores.get(key);
  if (existing !== undefined) {
    return existing;
  }

  const store = makeStore<PullRequestState>({ status: "loading" });
  stores.set(key, store);
  loadPullRequest(botId, ref);

  return store;
};

/** Follows a pull request that a bot named. The first view of it loads it. */
export const usePullRequest = (botId: BotId, ref: PullRequestRef) => useStore(storeOf(botId, ref));

/**
 * Runs a write on GitHub and shows the pull request that it answers with. A failed write rejects with
 * GitHub's message, so the view that started it can show it.
 */
export const writePullRequest = (ref: PullRequestRef, write: Promise<PullRequest>) =>
  write.then(
    (pull) => stores.get(keyOf(ref))?.set(() => ({ status: "loaded", pull })),
    (error: unknown) => Promise.reject(new Error(messageOf(error))),
  );

/** A comment on lines of the diff that waits for the operator's next review. */
export type PendingComment = PullRequestReviewComment & { readonly id: string };

/** Holds the pending comments of each pull request until a review sends them or the page closes. */
const pendingStores = new Map<
  string,
  ReturnType<typeof makeStore<ReadonlyArray<PendingComment>>>
>();

const pendingStoreOf = (ref: PullRequestRef) => {
  const key = keyOf(ref);
  const existing = pendingStores.get(key);
  if (existing !== undefined) {
    return existing;
  }

  const store = makeStore<ReadonlyArray<PendingComment>>([]);
  pendingStores.set(key, store);

  return store;
};

/** Follows the comments that wait for the next review of a pull request. */
export const usePendingComments = (ref: PullRequestRef) => useStore(pendingStoreOf(ref));

/** Keeps a comment for the next review. */
export const addPendingComment = (ref: PullRequestRef, comment: PullRequestReviewComment) =>
  pendingStoreOf(ref).set((comments) => [...comments, { ...comment, id: crypto.randomUUID() }]);

/** Discards a comment that waits for the next review. */
export const discardPendingComment = (ref: PullRequestRef, id: string) =>
  pendingStoreOf(ref).set((comments) => comments.filter((comment) => comment.id !== id));

/**
 * Sends a review. With pending comments it sends them along and clears them once GitHub has them,
 * so a failed send keeps them.
 */
export const sendReview = (
  botId: BotId,
  ref: PullRequestRef,
  event: "approve" | "request_changes" | "comment",
  body: string,
) => {
  const pending = pendingStoreOf(ref).get();
  if (pending.length === 0 && event !== "comment") {
    return writePullRequest(ref, client.reviewPullRequest(botId, ref, event, body));
  }

  const comments = pending.map(({ id: _id, ...comment }) => comment);

  return writePullRequest(
    ref,
    client.submitPullRequestReview(botId, ref, event, body, comments),
  ).then(() =>
    pendingStoreOf(ref).set((current) => current.filter((comment) => !pending.includes(comment))),
  );
};

/**
 * The pull request in the right pane of a bot. `file` scrolls the Files tab to that file. Each open
 * gets a new `id`, so the pane starts again on its first tab.
 */
export interface OpenPullRequest {
  readonly id: string;
  readonly botId: BotId;
  readonly ref: PullRequestRef;
  readonly file: string | null;
}

/** Holds the pull request of the right pane. Only one pane shows at a time. */
const openPullStore = makeStore<OpenPullRequest | null>(null);

/** Follows the pull request of the right pane. */
export const useOpenPullRequest = () => useStore(openPullStore);

/** Reads the pull request of the right pane now, such as when a bot opens. */
export const openPullRequestNow = () => openPullStore.get();

/** Shows a pull request in the right pane, on its description or at one file. */
export const openPullRequest = (botId: BotId, ref: PullRequestRef, file: string | null = null) =>
  openPullStore.set(() => ({ id: crypto.randomUUID(), botId, ref, file }));

/** Closes the pull request pane. */
export const closePullRequest = () => openPullStore.set(() => null);

/** Tells whether two refs name the same pull request. */
export const isSamePullRequest = (a: PullRequestRef, b: PullRequestRef) => keyOf(a) === keyOf(b);

/** A link that the composer shows as a chip: its text and its URL. */
export interface ChipLink {
  readonly text: string;
  readonly href: string;
}

/** What "Add to chat" puts in a bot's composer: the pull request, the lines and the comment on them. */
export interface ChatInsert {
  readonly pull: ChipLink;
  readonly lines: ChipLink;
  readonly comment: string;
}

/** Holds the inserts that wait for a bot's composer. The composer takes them when it shows. */
const chatInsertStores = new Map<BotId, ReturnType<typeof makeStore<ReadonlyArray<ChatInsert>>>>();

const chatInsertStoreOf = (botId: BotId) => {
  const existing = chatInsertStores.get(botId);
  if (existing !== undefined) {
    return existing;
  }

  const store = makeStore<ReadonlyArray<ChatInsert>>([]);
  chatInsertStores.set(botId, store);

  return store;
};

/** Puts a comment on lines in a bot's composer, or keeps it until the composer shows. */
export const queueChatInsert = (botId: BotId, insert: ChatInsert) =>
  chatInsertStoreOf(botId).set((inserts) => [...inserts, insert]);

/** Hands each waiting insert of a bot to its composer, now and when a new one comes. */
export const followChatInserts = (botId: BotId, take: (insert: ChatInsert) => void) => {
  const store = chatInsertStoreOf(botId);
  const drain = () => {
    const waiting = store.get();
    if (waiting.length === 0) {
      return;
    }

    store.set(() => []);
    waiting.forEach(take);
  };

  drain();

  return store.subscribe(drain);
};
