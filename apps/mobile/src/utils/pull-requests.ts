import "expo-sqlite/localStorage/install";

import { makeStore, type Servers } from "@clots/client-runtime";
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
 * The pull requests that the phone loaded in this run. The row in the thread and the sheet share
 * one copy, so the sheet opens at once with what the row shows, and a review shows on both.
 */
const loaded = new Map<string, ReturnType<typeof makeStore<PullRequestState>>>();

/** Loads the pull request again from GitHub, through the server of the bot that named it. */
const load = (client: Servers, botId: BotId, ref: PullRequestRef) => {
  const store = pullRequestStore(client, botId, ref);

  void client.getPullRequest(botId, ref).then(
    (pullRequest) => store.set(() => ({ pullRequest, error: null })),
    (cause: { message?: string }) =>
      store.set((current) => ({ ...current, error: cause.message ?? "GitHub did not answer." })),
  );
};

/**
 * Gives the store of a pull request. The first view that reads it loads it, and each view that
 * opens later loads it again, so the checks and the threads stay current.
 */
export function pullRequestStore(client: Servers, botId: BotId, ref: PullRequestRef) {
  const key = pullRequestKey(ref);
  const known = loaded.get(key);
  if (known !== undefined) {
    return known;
  }

  const store = makeStore<PullRequestState>({ pullRequest: null, error: null }, () => {
    load(client, botId, ref);

    return () => {};
  });
  loaded.set(key, store);

  return store;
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
  pullRequestStore(client, botId, ref).set(() => ({ pullRequest, error: null }));

  return pullRequest;
}

const HIDE_TESTS_KEY = "clots.pull-request-hide-tests";

/** Whether the files of a pull request leave out the tests. The phone keeps the choice for every pull request. */
export const testsHidden = makeStore(localStorage.getItem(HIDE_TESTS_KEY) === "on");

/** Shows or hides the test files, and keeps the choice for the next start. */
export const setTestsHidden = (hidden: boolean) => {
  localStorage.setItem(HIDE_TESTS_KEY, hidden ? "on" : "off");
  testsHidden.set(() => hidden);
};
