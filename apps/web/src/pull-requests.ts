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
