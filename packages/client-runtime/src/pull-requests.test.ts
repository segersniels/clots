import {
  ClotsRpcs,
  GitHubError,
  PullRequest,
  PullRequestRef,
  type BotId,
  type PullRequestSummary,
} from "@clots/contracts";
import { expect, test } from "bun:test";
import { Effect, Schema } from "effect";
import { Rpc, RpcClient, RpcGroup, RpcServer } from "effect/rpc";

import {
  isPullRequestPage,
  isTestFile,
  isUnknownRpcDefect,
  languageOfPath,
  makePullRequestCache,
  parsePatch,
  pullRequestChipOf,
  pullRequestsIn,
  setFileViewedInPullRequest,
  summarizePullRequest,
  tokenizePatchRows,
  withUnknownRpcFallback,
  type PullRequestSource,
} from "./pull-requests.ts";

test("finds each linked pull request once, in order", () => {
  expect(
    pullRequestsIn(
      "See https://github.com/a/b.c/pull/12, then https://github.com/x/y/pull/3/files and https://github.com/a/b.c/pull/12 again. Not https://github.com/a/b/issues/4.",
    ),
  ).toEqual([
    { owner: "a", repo: "b.c", number: 12 },
    { owner: "x", repo: "y", number: 3 },
  ]);
});

test("opens only links to the pull request itself in the review window", () => {
  expect(
    ["https://github.com/a/b.c/pull/12", "https://github.com/a/b/pull/12/"].map(isPullRequestPage),
  ).toEqual([true, true]);
  expect(
    [
      "https://github.com/a/b/pull/12#issuecomment-1",
      "https://github.com/a/b/pull/12#discussion_r2",
      "https://github.com/a/b/pull/12/files#r3",
      "https://github.com/a/b/pull/12/commits/abc",
    ].map(isPullRequestPage),
  ).toEqual([false, false, false, false]);
});

test("names eval files and other languages' test files by the Hide tests rule", () => {
  expect(
    [
      "src/agent.eval.ts",
      "evals/summary.ts",
      "apps/server/eval/setup.ts",
      "internal/diff/diff_test.go",
      "tools/test_parse.py",
      "src/__snapshots__/a.snap",
    ].map(isTestFile),
  ).toEqual([true, true, true, true, true, true]);
  expect(
    ["src/evaluate.ts", "src/retrieval.ts", "latest_news.py", "src/test_utils.ts"].map(isTestFile),
  ).toEqual([false, false, false, false]);
});

test("names test files by the Hide tests rule", () => {
  expect(
    ["a/Thing.test.tsx", "b.spec.ts", "src/__tests__/x.ts", "test/setup.ts", "apps/test/a.go"].map(
      isTestFile,
    ),
  ).toEqual([true, true, true, true, true]);
  expect(["src/testing.ts", "latest/a.ts", "contest.ts", "src/tests/a.ts"].map(isTestFile)).toEqual(
    [false, false, false, false],
  );
});

test("numbers the rows of a patch from its hunk headers", () => {
  const patch = [
    "@@ -50,3 +63,3 @@ export function Tasks() {",
    " const a = 1;",
    "-const b = 2;",
    "+const b = 3;",
    "\\ No newline at end of file",
    "@@ -90 +93,2 @@",
    "+added",
    " end",
  ].join("\n");

  expect(parsePatch(patch)).toEqual([
    {
      kind: "hunk",
      oldLine: null,
      newLine: null,
      text: "@@ -50,3 +63,3 @@ export function Tasks() {",
    },
    { kind: "context", oldLine: 50, newLine: 63, text: "const a = 1;" },
    { kind: "del", oldLine: 51, newLine: null, text: "const b = 2;" },
    { kind: "add", oldLine: null, newLine: 64, text: "const b = 3;" },
    { kind: "hunk", oldLine: null, newLine: null, text: "@@ -90 +93,2 @@" },
    { kind: "add", oldLine: null, newLine: 93, text: "added" },
    { kind: "context", oldLine: 90, newLine: 94, text: "end" },
  ]);
});

test("colors the old and the new side each as one stream", () => {
  const rows = parsePatch(
    ["@@ -1,3 +1,3 @@", " a", "-b", "+B", " c", "@@ -9 +9 @@", "-d", "+D"].join("\n"),
  );
  /** Marks each line with its side and its index in that side's stream. */
  const tokenize = (side: string) => (code: string) =>
    code.split("\n").map((text, index) => `${side}${index}:${text}`);
  const calls: string[] = [];

  const lines = tokenizePatchRows(rows, (code) => {
    calls.push(code);

    return tokenize(calls.length === 1 ? "old" : "new")(code);
  });

  expect(calls).toEqual(["a\nb\nc\nd", "a\nB\nc\nD"]);
  expect(lines).toEqual([null, "new0:a", "old1:b", "new1:B", "new2:c", null, "old3:d", "new3:D"]);
});

test("names the language of a file from its extension", () => {
  expect(["a/b.tsx", "x.MJS", "Makefile", "c.json", "d.go"].map(languageOfPath)).toEqual([
    "tsx",
    "javascript",
    "",
    "json",
    "go",
  ]);
});

test("reads the links that the composer writes as pull request and lines chips", () => {
  const ref = { owner: "a", repo: "b", number: 12 };
  const sha = "0".repeat(64);
  expect(pullRequestChipOf("#12", "https://github.com/a/b/pull/12")).toEqual({
    kind: "pull",
    ref,
    label: "#12",
  });
  expect(
    pullRequestChipOf(
      "#12 src/app/Composer.tsx:30-31",
      `https://github.com/a/b/pull/12/files#diff-${sha}R30-R31`,
    ),
  ).toEqual({ kind: "lines", ref, path: "src/app/Composer.tsx", label: "#12 Composer.tsx:30-31" });
  // A link that a bot wrote with other text, or to another pull request, stays a link.
  expect(pullRequestChipOf("the PR", "https://github.com/a/b/pull/12")).toBeNull();
  expect(pullRequestChipOf("#13", "https://github.com/a/b/pull/12")).toBeNull();
  expect(pullRequestChipOf("#12 a.ts:3", "https://github.com/a/b/pull/12/files")).toBeNull();
});

const SAMPLE_BOT = "bot-1" as BotId;
const SAMPLE_REF: PullRequestRef = { owner: "segersniels", repo: "clots", number: 42 };

const samplePull = (overrides: Partial<PullRequest> = {}): PullRequest => ({
  ref: SAMPLE_REF,
  url: "https://github.com/segersniels/clots/pull/42",
  title: "Add lazy pull request summaries",
  body: "Cuts wire bytes for inline cards.",
  branch: "perf/pr-summary-lazy-diff",
  state: "open",
  checks: "passed",
  additions: 120,
  deletions: 30,
  author: { login: "mara", avatarUrl: "https://avatars/mara" },
  createdAt: 1_700_000_000_000,
  viewerIsAuthor: false,
  viewerReview: null,
  files: [
    {
      path: "src/a.ts",
      additions: 100,
      deletions: 20,
      patch: "@@ -1 +1 @@\n+big diff",
      viewed: false,
    },
    {
      path: "src/b.ts",
      additions: 20,
      deletions: 10,
      patch: "@@ -1 +1 @@\n+more diff",
      viewed: true,
    },
  ],
  threads: [
    {
      id: "T1",
      path: "src/a.ts",
      line: 1,
      side: "RIGHT",
      resolved: false,
      resolvedBy: null,
      outdated: false,
      comments: [
        {
          id: "C1",
          author: { login: "me", avatarUrl: "https://avatars/me" },
          body: "Looks good",
          createdAt: 1_700_000_001_000,
        },
      ],
    },
  ],
  conversation: [],
  reviewers: [],
  ...overrides,
});

const sampleSummary = (overrides: Partial<PullRequestSummary> = {}): PullRequestSummary => ({
  ...summarizePullRequest(samplePull()),
  ...overrides,
});

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

test("summarizePullRequest strips patches, viewed flags, threads, conversation and reviewers", () => {
  const full = samplePull();
  const summary = summarizePullRequest(full);

  expect(summary.files).toEqual([
    { path: "src/a.ts", additions: 100, deletions: 20 },
    { path: "src/b.ts", additions: 20, deletions: 10 },
  ]);
  expect("threads" in summary).toBe(false);
  expect("conversation" in summary).toBe(false);
  expect("reviewers" in summary).toBe(false);
  expect("patch" in summary.files[0]!).toBe(false);
});

test("setFileViewedInPullRequest updates only the targeted file", () => {
  const updated = setFileViewedInPullRequest(samplePull(), "src/a.ts", true);

  expect(updated.files.map((file) => [file.path, file.viewed])).toEqual([
    ["src/a.ts", true],
    ["src/b.ts", true],
  ]);
});

test("withUnknownRpcFallback falls back on an older server defect and preserves real GitHubError", async () => {
  expect(
    isUnknownRpcDefect("Unknown request tag: GetPullRequestSummary", "GetPullRequestSummary"),
  ).toBe(true);
  expect(
    isUnknownRpcDefect(
      new Error("Unknown request tag: MarkPullRequestFileViewed"),
      "MarkPullRequestFileViewed",
    ),
  ).toBe(true);
  expect(isUnknownRpcDefect("Unknown request tag: OtherRpc", "GetPullRequestSummary")).toBe(false);

  // Connect a real ClotsRpcs client to a legacy RpcServer that only knows GetPullRequest and SetPullRequestFileViewed.
  const LegacyRpcs = RpcGroup.make(
    Rpc.make("GetPullRequest", {
      payload: { ref: PullRequestRef },
      success: PullRequest,
      error: GitHubError,
    }),
    Rpc.make("SetPullRequestFileViewed", {
      payload: { ref: PullRequestRef, path: Schema.String, viewed: Schema.Boolean },
      success: PullRequest,
      error: GitHubError,
    }),
  );

  let legacyGetCalls = 0;
  let legacyViewedCalls = 0;
  let detectedOldServer = false;

  const { summary, viewedResult } = await Effect.runPromise(
    Effect.gen(function* () {
      let clientRef:
        | {
            write: (response: unknown) => Effect.Effect<void>;
          }
        | undefined;
      const server = yield* RpcServer.makeNoSerialization(LegacyRpcs, {
        onFromServer: (response) => clientRef!.write(response),
      });
      const rpcClient = yield* RpcClient.makeNoSerialization(ClotsRpcs, {
        supportsAck: true,
        onFromClient: ({ message }) => server.write(0, message as never),
      });
      clientRef = rpcClient as unknown as typeof clientRef;
      const rpc = rpcClient.client;

      const summary = yield* withUnknownRpcFallback(
        "GetPullRequestSummary",
        () => rpc.GetPullRequestSummary({ ref: SAMPLE_REF }),
        () => rpc.GetPullRequest({ ref: SAMPLE_REF }).pipe(Effect.map(summarizePullRequest)),
        () => {
          detectedOldServer = true;
        },
      );

      const viewedResult = yield* withUnknownRpcFallback(
        "MarkPullRequestFileViewed",
        () => rpc.MarkPullRequestFileViewed({ ref: SAMPLE_REF, path: "src/a.ts", viewed: true }),
        () =>
          rpc
            .SetPullRequestFileViewed({ ref: SAMPLE_REF, path: "src/a.ts", viewed: true })
            .pipe(Effect.as({ path: "src/a.ts", viewed: true })),
      );

      return { summary, viewedResult };
    }).pipe(
      Effect.scoped,
      Effect.provide(
        LegacyRpcs.toLayer({
          GetPullRequest: () =>
            Effect.sync(() => {
              legacyGetCalls += 1;

              return samplePull();
            }),
          SetPullRequestFileViewed: ({ path, viewed }) =>
            Effect.sync(() => {
              legacyViewedCalls += 1;

              return setFileViewedInPullRequest(samplePull(), path, viewed);
            }),
        }),
      ),
    ),
  );

  expect(detectedOldServer).toBe(true);
  expect(legacyGetCalls).toBe(1);
  expect(legacyViewedCalls).toBe(1);
  expect(summary).toEqual(sampleSummary());
  expect(viewedResult).toEqual({ path: "src/a.ts", viewed: true });

  // A typed GitHubError must NOT trigger the legacy fallback.
  let fallbackCalls = 0;
  const githubFailure = await Effect.runPromise(
    Effect.flip(
      withUnknownRpcFallback(
        "GetPullRequestSummary",
        () => Effect.fail(new GitHubError({ message: "PR not found" })),
        () => {
          fallbackCalls += 1;

          return Effect.succeed(sampleSummary());
        },
      ),
    ),
  );
  expect(githubFailure._tag).toBe("GitHubError");
  expect(fallbackCalls).toBe(0);
});

test("PR cache fetches only summaries for inline cards and avoids refetch churn within TTL", async () => {
  let clock = 1_000;
  let summaryCalls = 0;
  let fullCalls = 0;
  const source: PullRequestSource = {
    getPullRequestSummary: async () => {
      summaryCalls += 1;

      return sampleSummary({ title: `Summary #${summaryCalls}` });
    },
    getPullRequest: async () => {
      fullCalls += 1;

      return samplePull({ title: `Full #${fullCalls}` });
    },
    markPullRequestFileViewed: async (_botId, _ref, path, viewed) => ({ path, viewed }),
  };

  const cache = makePullRequestCache(source, { summaryTtlMs: 60_000, now: () => clock });
  const store = cache.summaryStore(SAMPLE_BOT, SAMPLE_REF);

  // First mount fetches summary only — never full PR with patches.
  const stop1 = store.subscribe(() => {});
  await flush();
  expect(summaryCalls).toBe(1);
  expect(fullCalls).toBe(0);
  expect(store.get()).toMatchObject({ status: "loaded", summary: { title: "Summary #1" } });

  // Simulate FlatList unmount + remount 10 seconds later (within 60s TTL): no refetch!
  stop1();
  clock += 10_000;
  const stop2 = store.subscribe(() => {});
  await flush();
  expect(summaryCalls).toBe(1);
  expect(fullCalls).toBe(0);

  // Explicit manual refresh bypasses TTL.
  await cache.loadSummary(SAMPLE_BOT, SAMPLE_REF, { force: true });
  expect(summaryCalls).toBe(2);
  expect(store.get()).toMatchObject({ status: "loaded", summary: { title: "Summary #2" } });

  // After TTL expires (>60s), remounting fetches fresh summary.
  stop2();
  clock += 65_000;
  const stop3 = store.subscribe(() => {});
  await flush();
  expect(summaryCalls).toBe(3);
  expect(fullCalls).toBe(0);
  stop3();
});

test("PR cache upgrades smoothly from summary to full PR and syncs summary cards", async () => {
  let summaryCalls = 0;
  let fullCalls = 0;
  const source: PullRequestSource = {
    getPullRequestSummary: async () => {
      summaryCalls += 1;

      return sampleSummary({ checks: "running" });
    },
    getPullRequest: async () => {
      fullCalls += 1;

      return samplePull({ checks: "passed", viewerReview: "approved" });
    },
    markPullRequestFileViewed: async (_botId, _ref, path, viewed) => ({ path, viewed }),
  };

  const cache = makePullRequestCache(source);
  const summaryStore = cache.summaryStore(SAMPLE_BOT, SAMPLE_REF);
  const fullStore = cache.fullStore(SAMPLE_BOT, SAMPLE_REF);

  // Inline card loads summary only.
  const stopSummary = summaryStore.subscribe(() => {});
  await flush();
  expect(summaryCalls).toBe(1);
  expect(fullCalls).toBe(0);
  expect(summaryStore.get()).toMatchObject({ status: "loaded", summary: { checks: "running" } });
  expect(fullStore.get()).toEqual({ status: "loading" });

  // Opening the PR pane subscribes to fullStore + triggers force refresh; in-flight dedupes to 1 call.
  const stopFull = fullStore.subscribe(() => {});
  await cache.loadFull(SAMPLE_BOT, SAMPLE_REF, { force: true });
  expect(fullCalls).toBe(1);
  expect(fullStore.get()).toMatchObject({ status: "loaded", pull: { checks: "passed" } });
  // Summary store is synced from full PR so inline cards stay up to date.
  expect(summaryStore.get()).toMatchObject({
    status: "loaded",
    summary: { checks: "passed", viewerReview: "approved" },
  });

  stopFull();
  stopSummary();
});

test("markFileViewed updates viewed state optimistically without refetching full PR and rolls back on failure", async () => {
  let fullCalls = 0;
  let viewedCalls = 0;
  let shouldFail = false;

  const source: PullRequestSource = {
    getPullRequestSummary: async () => sampleSummary(),
    getPullRequest: async () => {
      fullCalls += 1;

      return samplePull();
    },
    markPullRequestFileViewed: async (_botId, _ref, path, viewed) => {
      viewedCalls += 1;
      if (shouldFail) {
        throw new Error("GitHub rejected viewed toggle");
      }

      return { path, viewed };
    },
  };

  const cache = makePullRequestCache(source);
  const fullStore = cache.fullStore(SAMPLE_BOT, SAMPLE_REF);
  const stop = fullStore.subscribe(() => {});
  await flush();
  expect(fullCalls).toBe(1);

  // Mark src/a.ts as viewed: updates immediately without calling getPullRequest again.
  const pending = cache.markFileViewed(SAMPLE_BOT, SAMPLE_REF, "src/a.ts", true);
  const optimistic = fullStore.get();
  expect(optimistic.status).toBe("loaded");
  if (optimistic.status === "loaded") {
    expect(optimistic.pull.files.find((file) => file.path === "src/a.ts")?.viewed).toBe(true);
  }

  await pending;
  expect(viewedCalls).toBe(1);
  expect(fullCalls).toBe(1);

  // When the mutation fails, the optimistic flag rolls back cleanly.
  shouldFail = true;
  await expect(cache.markFileViewed(SAMPLE_BOT, SAMPLE_REF, "src/a.ts", false)).rejects.toThrow(
    "GitHub rejected viewed toggle",
  );
  const rolledBack = fullStore.get();
  expect(rolledBack.status).toBe("loaded");
  if (rolledBack.status === "loaded") {
    expect(rolledBack.pull.files.find((file) => file.path === "src/a.ts")?.viewed).toBe(true);
  }

  stop();
});

test("markFileViewed keeps the answer of a full fetch that still runs, with the toggle on top", async () => {
  let answerRefresh: (pull: PullRequest) => void = () => {};
  let fullCalls = 0;

  const source: PullRequestSource = {
    getPullRequestSummary: async () => sampleSummary(),
    getPullRequest: () => {
      fullCalls += 1;
      if (fullCalls !== 2) {
        return Promise.resolve(samplePull());
      }

      return new Promise<PullRequest>((resolve) => {
        answerRefresh = resolve;
      });
    },
    markPullRequestFileViewed: async (_botId, _ref, path, viewed) => ({ path, viewed }),
  };

  const cache = makePullRequestCache(source);
  const fullStore = cache.fullStore(SAMPLE_BOT, SAMPLE_REF);
  const stop = fullStore.subscribe(() => {});
  await flush();

  // The pane opens again and forces a fetch. The operator marks a file before GitHub answers.
  const refresh = cache.loadFull(SAMPLE_BOT, SAMPLE_REF, { force: true });
  await cache.markFileViewed(SAMPLE_BOT, SAMPLE_REF, "src/a.ts", true);

  // GitHub read the files before it took the change, so its answer has the old flag and a new title.
  answerRefresh({ ...samplePull(), title: "Fresh title" });
  await refresh;

  const refreshed = fullStore.get();
  expect(refreshed.status).toBe("loaded");
  if (refreshed.status === "loaded") {
    expect(refreshed.pull.title).toBe("Fresh title");
    expect(refreshed.pull.files.find((file) => file.path === "src/a.ts")?.viewed).toBe(true);
  }

  // The next fetch has no toggle to keep, so GitHub's own flag shows again.
  await flush();
  await cache.loadFull(SAMPLE_BOT, SAMPLE_REF, { force: true });
  const latest = fullStore.get();
  expect(fullCalls).toBe(3);
  expect(latest.status).toBe("loaded");
  if (latest.status === "loaded") {
    expect(latest.pull.files.find((file) => file.path === "src/a.ts")?.viewed).toBe(false);
  }

  stop();
});
