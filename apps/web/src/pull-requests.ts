import { makeStore } from "@clots/client-runtime";
import type { BotId, PullRequest, PullRequestRef } from "@clots/contracts";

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
