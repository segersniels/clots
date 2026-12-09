import "expo-sqlite/localStorage/install";

import {
  makePullRequestCache,
  makeStore,
  type PullRequestCache,
  type Servers,
} from "@clots/client-runtime";
import type { BotId, PullRequest, PullRequestRef } from "@clots/contracts";

/** What the phone knows of a pull request: the last copy from GitHub, and why the last load failed. */
export interface PullRequestState {
  readonly pullRequest: PullRequest | null;
  readonly error: string | null;
}

/**
 * Names a pull request in a route and in the cache, such as `segersniels/clots/5219`. It has no `#`,
 * which a link would read as the start of a fragment.
 */
export const pullRequestKey = (ref: PullRequestRef) => `${ref.owner}/${ref.repo}/${ref.number}`;

/** Reads a key back into the reference of its pull request. */
export const pullRequestRefOf = (key: string): PullRequestRef => {
  const [, owner = "", repo = "", number = "0"] = /^([^/]+)\/([^/]+)\/(\d+)$/.exec(key) ?? [];

  return { owner, repo, number: Number(number) };
};

/**
 * Holds one pull request cache per `Servers` instance. Summaries and full copies share a freshness
 * TTL so FlatList item unmount/remount on scroll does not re-fetch freshly loaded pull requests.
 */
const caches = new WeakMap<Servers, PullRequestCache>();

const cacheOf = (client: Servers) => {
  const known = caches.get(client);
  if (known !== undefined) {
    return known;
  }

  const cache = makePullRequestCache(client, {
    fallbackErrorMessage: "GitHub did not answer.",
  });
  caches.set(client, cache);

  return cache;
};

/**
 * Gives the lightweight summary store for inline pull request rows in a thread. Never fetches
 * unified diff patches, and avoids re-fetching while fresh across FlatList scroll remounts.
 */
export function pullRequestSummaryStore(client: Servers, botId: BotId, ref: PullRequestRef) {
  return cacheOf(client).summaryStore(botId, ref);
}

/**
 * Gives the full pull request store (with diff patches, threads, conversation and reviewers) for
 * the review sheet screens. Syncs updated summaries back to inline thread rows.
 */
export function pullRequestStore(client: Servers, botId: BotId, ref: PullRequestRef) {
  return cacheOf(client).fullStore(botId, ref);
}

/** Forces a fresh fetch of the full pull request, bypassing the TTL cache. */
export function refreshPullRequest(client: Servers, botId: BotId, ref: PullRequestRef) {
  return cacheOf(client).loadFull(botId, ref, { force: true });
}

/** Forces a fresh fetch of the pull request summary, bypassing the TTL cache. */
export function refreshPullRequestSummary(client: Servers, botId: BotId, ref: PullRequestRef) {
  return cacheOf(client).loadSummary(botId, ref, { force: true });
}

/**
 * Sends a change to GitHub and keeps the pull request that the server sends back. It fails with
 * GitHub's own message, which the form shows under its box.
 */
export async function changePullRequest(
  client: Servers,
  botId: BotId,
  ref: PullRequestRef,
  send: () => Promise<PullRequest>,
) {
  const pullRequest = await send().catch((cause: { message?: string }) => {
    throw new Error(cause.message ?? "GitHub did not take the change.");
  });
  // Ensure the record exists so applying updates both full and summary stores.
  const cache = cacheOf(client);
  cache.fullStore(botId, ref);
  cache.applyFull(ref, pullRequest);

  return pullRequest;
}

/** Optimistically toggles a file's viewed state and sends the lightweight mutation to GitHub. */
export async function markPullRequestFileViewed(
  client: Servers,
  botId: BotId,
  ref: PullRequestRef,
  path: string,
  viewed: boolean,
) {
  return cacheOf(client)
    .markFileViewed(botId, ref, path, viewed)
    .catch((cause: { message?: string }) => {
      throw new Error(cause.message ?? "GitHub did not take the change.");
    });
}

const HIDE_TESTS_KEY = "clots.pull-request-hide-tests";

/** Whether the files of a pull request leave out the tests. The phone keeps the choice for every pull request. */
export const testsHidden = makeStore(localStorage.getItem(HIDE_TESTS_KEY) === "on");

/** Shows or hides the test files, and keeps the choice for the next start. */
export const setTestsHidden = (hidden: boolean) => {
  localStorage.setItem(HIDE_TESTS_KEY, hidden ? "on" : "off");
  testsHidden.set(() => hidden);
};
