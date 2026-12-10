import type { BotId, PullRequest, PullRequestRef, PullRequestSummary } from "@clots/contracts";
import { Effect } from "effect";

import { makeStore, type Store } from "./store.ts";

/** Matches a link to a pull request on GitHub, such as `https://github.com/segersniels/clots/pull/12`. */
const PULL_REQUEST_LINK = /https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)/g;

/** Finds the pull requests that a message links to, each once, in the order of the message. */
export const pullRequestsIn = (text: string): ReadonlyArray<PullRequestRef> => {
  const seen = new Set<string>();
  const refs: PullRequestRef[] = [];

  for (const [link, owner, repo, number] of text.matchAll(PULL_REQUEST_LINK)) {
    if (seen.has(link)) {
      continue;
    }

    seen.add(link);
    refs.push({ owner: owner!, repo: repo!, number: Number(number) });
  }

  return refs;
};

/** Matches a link to the pull request itself, not to a comment, a file or a commit in it. */
const PULL_REQUEST_PAGE = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+\/?$/;

/** Checks whether a link opens the pull request itself, so that a link to one of its comments still opens on GitHub. */
export const isPullRequestPage = (link: string) => PULL_REQUEST_PAGE.test(link);

/** A chip that the composer puts in a message: a pull request, or lines of one of its files. */
export type PullRequestChip =
  | { readonly kind: "pull"; readonly ref: PullRequestRef; readonly label: string }
  | {
      readonly kind: "lines";
      readonly ref: PullRequestRef;
      readonly path: string;
      readonly label: string;
    };

/** Matches a link to lines of a file in a pull request, such as `.../pull/12/files#diff-<sha>R30-R31`. */
const LINES_LINK =
  /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)\/files#diff-[0-9a-f]{64}[LR]\d+(?:-[LR]\d+)?$/;

/** Matches the text of a lines chip: the number, the path and the lines, such as `#12 src/a.ts:30-31`. */
const LINES_TEXT = /^#(\d+) (\S+):(\d+(?:-\d+)?)$/;

/**
 * Reads a markdown link as a chip when the composer wrote it: `[#12](pull URL)` for a pull request,
 * or `[#12 path:30-31](lines URL)` for lines. Claude reads the link, the chip shows the file name.
 */
export const pullRequestChipOf = (text: string, href: string): PullRequestChip | null => {
  const [ref] = pullRequestsIn(href);
  if (ref === undefined) {
    return null;
  }

  if (isPullRequestPage(href) && text === `#${ref.number}`) {
    return { kind: "pull", ref, label: text };
  }

  const lines = LINES_TEXT.exec(text);
  if (!LINES_LINK.test(href) || lines === null || Number(lines[1]) !== ref.number) {
    return null;
  }

  const path = lines[2]!;

  return { kind: "lines", ref, path, label: `#${ref.number} ${path.split("/").pop()}:${lines[3]}` };
};

/** Matches a markdown link that can be a chip. `pullRequestChipOf` decides. */
export const CHIP_LINK = /\[(#\d+(?: \S+:\d+(?:-\d+)?)?)\]\((https:\/\/github\.com\/[^)\s]+)\)/g;

/**
 * Matches the path of a test or eval file, which Hide tests leaves out of the files and the totals:
 * `a.test.ts`, `a.eval.ts`, `a_test.go`, `test_a.py`, or a file in `test/`, `evals/`, `__tests__/` or
 * `__snapshots__/`.
 */
const TEST_FILE =
  /\.(?:test|spec|eval)\.|_(?:test|spec)\.\w+$|(?:^|\/)test_[^/]*\.py$|(?:^|\/)(?:__tests__|__snapshots__|test|evals?)\//;

export const isTestFile = (path: string) => TEST_FILE.test(path);

/** One row of a unified diff. A hunk row holds its `@@` header and no line numbers. */
export interface PatchRow {
  readonly kind: "hunk" | "add" | "del" | "context";
  readonly oldLine: number | null;
  readonly newLine: number | null;
  readonly text: string;
}

/** Matches a hunk header, such as `@@ -50,94 +63,105 @@ export function Tasks() {`. */
const HUNK_HEADER = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

/** Splits the patch of a file into rows with old and new line numbers, without the `+`, `-` or space mark. */
export const parsePatch = (patch: string): ReadonlyArray<PatchRow> => {
  const rows: PatchRow[] = [];
  let oldLine = 0;
  let newLine = 0;

  for (const line of patch.split("\n")) {
    const hunk = HUNK_HEADER.exec(line);

    if (hunk !== null) {
      oldLine = Number(hunk[1]);
      newLine = Number(hunk[2]);
      rows.push({ kind: "hunk", oldLine: null, newLine: null, text: line });
    } else if (line.startsWith("+")) {
      rows.push({ kind: "add", oldLine: null, newLine: newLine++, text: line.slice(1) });
    } else if (line.startsWith("-")) {
      rows.push({ kind: "del", oldLine: oldLine++, newLine: null, text: line.slice(1) });
    } else if (line.startsWith(" ")) {
      rows.push({ kind: "context", oldLine: oldLine++, newLine: newLine++, text: line.slice(1) });
    }
    // "\ No newline at end of file" and a trailing empty line are not rows.
  }

  return rows;
};

/** File extensions that `loadTokenizer` does not know by themselves. */
const EXTENSION_LANGUAGES: Record<string, string> = {
  cjs: "javascript",
  cts: "typescript",
  mjs: "javascript",
  mts: "typescript",
};

/**
 * Names the language of a file for `loadTokenizer`, from its extension. `loadTokenizer` returns
 * null for a language that it does not list, so such a file stays plain text.
 */
export const languageOfPath = (path: string) => {
  const name = path.split("/").pop() ?? "";
  const extension = name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";

  return EXTENSION_LANGUAGES[extension] ?? extension;
};

/**
 * Colors the code of each diff row, in row order, with `null` for a hunk row. The old side and the
 * new side each run as one stream across the hunks, so a comment or a string that spans lines keeps
 * its color. A deleted line takes its color from the old side, and an added or unchanged line from
 * the new side, as t3code does. `tokenizeLines` turns code into one item per line, such as tokens.
 */
export const tokenizePatchRows = <Line>(
  rows: ReadonlyArray<PatchRow>,
  tokenizeLines: (code: string) => ReadonlyArray<Line>,
): ReadonlyArray<Line | null> => {
  const sideCode = (kinds: ReadonlyArray<PatchRow["kind"]>) =>
    rows
      .filter((row) => kinds.includes(row.kind))
      .map((row) => row.text)
      .join("\n");
  const oldLines = tokenizeLines(sideCode(["context", "del"]));
  const newLines = tokenizeLines(sideCode(["context", "add"]));
  let oldIndex = 0;
  let newIndex = 0;

  return rows.map((row) => {
    if (row.kind === "hunk") {
      return null;
    }

    if (row.kind === "del") {
      return oldLines[oldIndex++]!;
    }

    // An unchanged line is on both sides, so both streams move on.
    if (row.kind === "context") {
      oldIndex += 1;
    }

    return newLines[newIndex++]!;
  });
};

/** How long a fetched pull request summary or full copy stays fresh across view unmounts. */
export const PULL_REQUEST_TTL_MS = 60_000;

/** Extracts the lightweight summary fields from a full pull request, dropping patches and threads. */
export const summarizePullRequest = (pull: PullRequest): PullRequestSummary => ({
  ref: pull.ref,
  url: pull.url,
  title: pull.title,
  body: pull.body,
  branch: pull.branch,
  state: pull.state,
  checks: pull.checks,
  additions: pull.additions,
  deletions: pull.deletions,
  ...(pull.author === undefined ? {} : { author: pull.author }),
  ...(pull.createdAt === undefined ? {} : { createdAt: pull.createdAt }),
  viewerIsAuthor: pull.viewerIsAuthor,
  viewerReview: pull.viewerReview,
  files: pull.files.map(({ path, additions, deletions }) => ({ path, additions, deletions })),
});

/** Returns a copy of `pull` with one file's `viewed` flag updated. */
export const setFileViewedInPullRequest = (
  pull: PullRequest,
  path: string,
  viewed: boolean,
): PullRequest => ({
  ...pull,
  files: pull.files.map((file) => (file.path === path ? { ...file, viewed } : file)),
});

/** Checks whether a server defect means the server is older than an RPC and does not know `tag`. */
export const isUnknownRpcDefect = (defect: unknown, tag: string) => {
  const text =
    typeof defect === "string"
      ? defect
      : typeof defect === "object" &&
          defect !== null &&
          "message" in defect &&
          typeof defect.message === "string"
        ? defect.message
        : String(defect);

  return text.includes(`Unknown request tag: ${tag}`);
};

/**
 * Runs a newer RPC and falls back to a legacy RPC when connected to an older server that dies with
 * `Unknown request tag: <tag>`. Real errors (such as `GitHubError`) propagate unchanged.
 */
export const withUnknownRpcFallback = <A, E, R>(
  tag: string,
  primary: () => Effect.Effect<A, E, R>,
  fallback: () => Effect.Effect<A, E, R>,
  onUnknown?: () => void,
): Effect.Effect<A, E, R> =>
  primary().pipe(
    Effect.catchDefect((defect) => {
      if (!isUnknownRpcDefect(defect, tag)) {
        return Effect.die(defect);
      }

      onUnknown?.();

      return fallback();
    }),
  );

/** What a view knows of a pull request summary: nothing yet, the summary, or why loading failed. */
export type PullRequestSummaryState =
  | { readonly status: "loading" }
  | { readonly status: "loaded"; readonly summary: PullRequestSummary }
  | { readonly status: "failed"; readonly message: string };

/** What a view knows of a full pull request: nothing yet, the full copy, or why loading failed. */
export type PullRequestFullState =
  | { readonly status: "loading" }
  | { readonly status: "loaded"; readonly pull: PullRequest }
  | { readonly status: "failed"; readonly message: string };

/** The client calls a pull request cache uses to load summaries, full diffs and viewed flags. */
export interface PullRequestSource {
  getPullRequestSummary(botId: BotId, ref: PullRequestRef): Promise<PullRequestSummary>;
  getPullRequest(botId: BotId, ref: PullRequestRef): Promise<PullRequest>;
  markPullRequestFileViewed(
    botId: BotId,
    ref: PullRequestRef,
    path: string,
    viewed: boolean,
  ): Promise<{ readonly path: string; readonly viewed: boolean }>;
}

/** Tuning knobs for `makePullRequestCache`. */
export interface PullRequestCacheOptions {
  /** How long a fetched summary stays fresh before a remount refreshes it. */
  readonly summaryTtlMs?: number;
  /** How long a fetched full pull request stays fresh before a remount refreshes it. */
  readonly fullTtlMs?: number;
  /** Fallback error message when a rejection carries no string `message`. */
  readonly fallbackErrorMessage?: string;
  /** Clock function, overridable in tests. */
  readonly now?: () => number;
}

/** Options for an explicit summary or full pull request load. */
export interface PullRequestLoadOptions {
  /** When true, ignores the freshness TTL and fetches fresh data from GitHub. */
  readonly force?: boolean;
}

/**
 * Coordinates pull request summaries and full pull requests across inline cards and detail panes.
 * Inline cards subscribe to `summaryStore` (never fetching patches), while panes and sheets
 * subscribe to `fullStore` and sync updated summaries back to inline cards.
 */
export interface PullRequestCache {
  summaryStore(botId: BotId, ref: PullRequestRef): Store<PullRequestSummaryState>;
  fullStore(botId: BotId, ref: PullRequestRef): Store<PullRequestFullState>;
  loadSummary(botId: BotId, ref: PullRequestRef, options?: PullRequestLoadOptions): Promise<void>;
  loadFull(botId: BotId, ref: PullRequestRef, options?: PullRequestLoadOptions): Promise<void>;
  /** Stores a full pull request returned by a mutation and syncs its summary. */
  applyFull(ref: PullRequestRef, pull: PullRequest): void;
  /** Optimistically toggles one file's viewed flag and sends the lightweight mutation. */
  markFileViewed(
    botId: BotId,
    ref: PullRequestRef,
    path: string,
    viewed: boolean,
  ): Promise<{ readonly path: string; readonly viewed: boolean }>;
}

const pullRequestCacheKey = (ref: PullRequestRef) => `${ref.owner}/${ref.repo}#${ref.number}`;

const pullRequestErrorText = (error: unknown, fallback: string) =>
  typeof error === "object" &&
  error !== null &&
  "message" in error &&
  typeof error.message === "string"
    ? error.message
    : fallback;

interface PullRequestRecord {
  botId: BotId;
  readonly ref: PullRequestRef;
  readonly summaryStore: ReturnType<typeof makeStore<PullRequestSummaryState>>;
  readonly fullStore: ReturnType<typeof makeStore<PullRequestFullState>>;
  summaryFetchedAt: number | null;
  fullFetchedAt: number | null;
  summaryVersion: number;
  fullVersion: number;
  inFlightSummary: Promise<void> | null;
  inFlightFull: Promise<void> | null;
  /**
   * The viewed flags that the operator set and that a running full fetch can still answer without.
   * A full answer takes these on top, so it does not undo a toggle.
   */
  readonly unconfirmedViewed: Map<string, boolean>;
}

/**
 * Creates a cache of pull request stores backed by `source`. Both summary and full stores respect
 * a freshness TTL so scrolling lists (such as React Native's FlatList) do not refetch on every
 * unmount/remount, while explicit `force: true` loads always refresh from GitHub.
 */
export const makePullRequestCache = (
  source: PullRequestSource,
  options: PullRequestCacheOptions = {},
): PullRequestCache => {
  const summaryTtlMs = options.summaryTtlMs ?? PULL_REQUEST_TTL_MS;
  const fullTtlMs = options.fullTtlMs ?? PULL_REQUEST_TTL_MS;
  const fallbackError = options.fallbackErrorMessage ?? "GitHub did not answer.";
  const now = options.now ?? Date.now;
  const records = new Map<string, PullRequestRecord>();

  const isFresh = (fetchedAt: number | null, ttlMs: number) =>
    fetchedAt !== null && now() - fetchedAt < ttlMs;

  const fetchSummary = (
    record: PullRequestRecord,
    botId: BotId,
    loadOptions: PullRequestLoadOptions = {},
  ): Promise<void> => {
    record.botId = botId;
    if (record.inFlightSummary !== null) {
      return record.inFlightSummary;
    }

    if (!loadOptions.force && isFresh(record.summaryFetchedAt, summaryTtlMs)) {
      return Promise.resolve();
    }

    const startVersion = record.summaryVersion;
    const request = source.getPullRequestSummary(botId, record.ref).then(
      (summary) => {
        if (record.summaryVersion !== startVersion) {
          return;
        }

        record.summaryFetchedAt = now();
        record.summaryStore.set(() => ({ status: "loaded", summary }));
      },
      (error: unknown) => {
        if (record.summaryVersion !== startVersion) {
          return;
        }

        record.summaryFetchedAt = now();
        record.summaryStore.set((current) =>
          current.status === "loaded"
            ? current
            : { status: "failed", message: pullRequestErrorText(error, fallbackError) },
        );
      },
    );
    const tracked = request.finally(() => {
      if (record.inFlightSummary === tracked) {
        record.inFlightSummary = null;
      }
    });
    record.inFlightSummary = tracked;

    return tracked;
  };

  const fetchFull = (
    record: PullRequestRecord,
    botId: BotId,
    loadOptions: PullRequestLoadOptions = {},
  ): Promise<void> => {
    record.botId = botId;
    if (record.inFlightFull !== null) {
      return record.inFlightFull;
    }

    if (
      !loadOptions.force &&
      record.fullStore.get().status === "loaded" &&
      isFresh(record.fullFetchedAt, fullTtlMs)
    ) {
      return Promise.resolve();
    }

    const startVersion = record.fullVersion;
    const request = source.getPullRequest(botId, record.ref).then(
      (pull) => {
        if (record.fullVersion !== startVersion) {
          return;
        }

        const fetchedAt = now();
        record.fullFetchedAt = fetchedAt;
        record.summaryFetchedAt = fetchedAt;
        record.summaryVersion += 1;
        record.fullStore.set(() => ({
          status: "loaded",
          pull: [...record.unconfirmedViewed].reduce(
            (current, [path, viewed]) => setFileViewedInPullRequest(current, path, viewed),
            pull,
          ),
        }));
        record.summaryStore.set(() => ({ status: "loaded", summary: summarizePullRequest(pull) }));
      },
      (error: unknown) => {
        if (record.fullVersion !== startVersion) {
          return;
        }

        record.fullFetchedAt = now();
        record.fullStore.set((current) =>
          current.status === "loaded"
            ? current
            : { status: "failed", message: pullRequestErrorText(error, fallbackError) },
        );
      },
    );
    const tracked = request.finally(() => {
      if (record.inFlightFull === tracked) {
        record.inFlightFull = null;
      }
    });
    record.inFlightFull = tracked;

    return tracked;
  };

  const recordOf = (botId: BotId, ref: PullRequestRef): PullRequestRecord => {
    const key = pullRequestCacheKey(ref);
    const existing = records.get(key);
    if (existing !== undefined) {
      existing.botId = botId;

      return existing;
    }

    const record: PullRequestRecord = {
      botId,
      ref,
      summaryStore: makeStore<PullRequestSummaryState>({ status: "loading" }, () => {
        void fetchSummary(record, record.botId);

        return () => {};
      }),
      fullStore: makeStore<PullRequestFullState>({ status: "loading" }, () => {
        void fetchFull(record, record.botId);

        return () => {};
      }),
      summaryFetchedAt: null,
      fullFetchedAt: null,
      summaryVersion: 0,
      fullVersion: 0,
      inFlightSummary: null,
      inFlightFull: null,
      unconfirmedViewed: new Map(),
    };
    records.set(key, record);

    return record;
  };

  return {
    summaryStore: (botId, ref) => recordOf(botId, ref).summaryStore,
    fullStore: (botId, ref) => recordOf(botId, ref).fullStore,
    loadSummary: (botId, ref, loadOptions) =>
      fetchSummary(recordOf(botId, ref), botId, loadOptions),
    loadFull: (botId, ref, loadOptions) => fetchFull(recordOf(botId, ref), botId, loadOptions),
    applyFull: (ref, pull) => {
      const record = records.get(pullRequestCacheKey(ref));
      if (record === undefined) {
        return;
      }

      const appliedAt = now();
      record.fullFetchedAt = appliedAt;
      record.summaryFetchedAt = appliedAt;
      record.fullVersion += 1;
      record.summaryVersion += 1;
      record.fullStore.set(() => ({ status: "loaded", pull }));
      record.summaryStore.set(() => ({ status: "loaded", summary: summarizePullRequest(pull) }));
    },
    markFileViewed: async (botId, ref, path, viewed) => {
      const record = recordOf(botId, ref);
      const before = record.fullStore.get();
      const previous =
        before.status === "loaded"
          ? before.pull.files.find((file) => file.path === path)?.viewed
          : undefined;

      const forget = () => {
        // A later toggle of the same file owns the flag now.
        if (record.unconfirmedViewed.get(path) === viewed) {
          record.unconfirmedViewed.delete(path);
        }
      };

      record.unconfirmedViewed.set(path, viewed);
      record.fullStore.set((current) =>
        current.status === "loaded"
          ? { status: "loaded", pull: setFileViewedInPullRequest(current.pull, path, viewed) }
          : current,
      );

      try {
        const answer = await source.markPullRequestFileViewed(botId, ref, path, viewed);

        // A full fetch that started before GitHub took the change can still answer with the old flag.
        if (record.inFlightFull === null) {
          forget();
        } else {
          void record.inFlightFull.then(forget);
        }

        return answer;
      } catch (error) {
        forget();

        if (previous !== undefined) {
          record.fullStore.set((current) => {
            if (current.status !== "loaded") {
              return current;
            }

            // Only roll back if the user has not toggled this file again while the request was in flight.
            const latest = current.pull.files.find((file) => file.path === path)?.viewed;
            if (latest !== viewed) {
              return current;
            }

            return {
              status: "loaded",
              pull: setFileViewedInPullRequest(current.pull, path, previous),
            };
          });
        }

        throw error;
      }
    },
  };
};
