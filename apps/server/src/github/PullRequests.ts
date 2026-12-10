import {
  GitHubError,
  type GitHubPerson,
  type PullRequest,
  type PullRequestConversationItem,
  type PullRequestFile,
  type PullRequestFileSummary,
  type PullRequestRef,
  type PullRequestReviewComment,
  type PullRequestReviewer,
  type PullRequestSummary,
} from "@clots/contracts";

/**
 * Reads only the metadata and file stats that inline pull request cards and links show, without
 * fetching unified diff patches, review threads, comments or reviewers. One call reads one page of
 * 100 files, and `$after` continues at the next page.
 */
export const PULL_REQUEST_SUMMARY_QUERY = `query($owner: String!, $repo: String!, $number: Int!, $after: String) {
  viewer { login }
  repository(owner: $owner, name: $repo) {
    pullRequest(number: $number) {
      url title body state headRefName additions deletions createdAt
      author { login avatarUrl }
      viewerLatestReview { state }
      commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }
      files(first: 100, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes { path additions deletions }
      }
    }
  }
}`;

/**
 * Reads what the review viewer shows in one call. The patches are not in GraphQL, so they come from
 * the REST files list.
 */
const PULL_REQUEST_QUERY = `query($owner: String!, $repo: String!, $number: Int!) {
  viewer { login }
  repository(owner: $owner, name: $repo) {
    pullRequest(number: $number) {
      id url title body state headRefName headRefOid additions deletions createdAt
      author { login avatarUrl }
      viewerLatestReview { state }
      commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }
      files(first: 100) { nodes { path viewerViewedState } }
      reviewThreads(first: 100) {
        nodes {
          id path line originalLine diffSide isResolved isOutdated
          resolvedBy { login }
          comments(first: 100) {
            nodes { id body createdAt author { login avatarUrl } pullRequestReview { id } }
          }
        }
      }
      comments(first: 100) { nodes { id body createdAt author { login avatarUrl } } }
      reviews(first: 100) { nodes { id body state submittedAt author { login avatarUrl } } }
      reviewRequests(first: 100) {
        nodes { requestedReviewer { ... on User { login avatarUrl } ... on Bot { login avatarUrl } } }
      }
      latestReviews(first: 100) { nodes { isMinimized author { login avatarUrl } } }
      latestOpinionatedReviews(first: 100) {
        nodes { state isMinimized author { login avatarUrl } commit { oid } }
      }
    }
  }
}`;

/** A deleted account shows as "ghost" on GitHub, with no avatar. */
interface GraphQLPerson {
  readonly login: string;
  readonly avatarUrl: string;
}

interface GraphQLComment {
  readonly id: string;
  readonly body: string;
  readonly createdAt: string;
  readonly author: GraphQLPerson | null;
}

/** The answer of `PULL_REQUEST_SUMMARY_QUERY`, as far as inline cards read it. */
export interface PullRequestSummaryData {
  readonly viewer: { readonly login: string };
  readonly repository: {
    readonly pullRequest: {
      readonly url: string;
      readonly title: string;
      readonly body: string;
      readonly state: "OPEN" | "CLOSED" | "MERGED";
      readonly headRefName: string;
      readonly additions: number;
      readonly deletions: number;
      readonly createdAt: string;
      readonly author: GraphQLPerson | null;
      readonly viewerLatestReview: { readonly state: string } | null;
      readonly commits: {
        readonly nodes: ReadonlyArray<{
          readonly commit: { readonly statusCheckRollup: { readonly state: string } | null };
        }>;
      };
      readonly files: {
        readonly pageInfo: { readonly hasNextPage: boolean; readonly endCursor: string | null };
        readonly nodes: ReadonlyArray<PullRequestFileSummary>;
      };
    };
  };
}

/** The answer of `PULL_REQUEST_QUERY`, as far as the viewer reads it. */
export interface PullRequestData {
  readonly viewer: { readonly login: string };
  readonly repository: {
    readonly pullRequest: {
      readonly id: string;
      readonly url: string;
      readonly title: string;
      readonly body: string;
      readonly state: "OPEN" | "CLOSED" | "MERGED";
      readonly headRefName: string;
      readonly headRefOid: string;
      readonly additions: number;
      readonly deletions: number;
      readonly createdAt: string;
      readonly author: GraphQLPerson | null;
      readonly viewerLatestReview: { readonly state: string } | null;
      readonly commits: {
        readonly nodes: ReadonlyArray<{
          readonly commit: { readonly statusCheckRollup: { readonly state: string } | null };
        }>;
      };
      readonly files: {
        readonly nodes: ReadonlyArray<{
          readonly path: string;
          readonly viewerViewedState: string;
        }>;
      };
      readonly reviewThreads: {
        readonly nodes: ReadonlyArray<{
          readonly id: string;
          readonly path: string;
          readonly line: number | null;
          readonly originalLine: number | null;
          readonly diffSide: "LEFT" | "RIGHT";
          readonly isResolved: boolean;
          readonly isOutdated: boolean;
          readonly resolvedBy: { readonly login: string } | null;
          readonly comments: {
            readonly nodes: ReadonlyArray<
              GraphQLComment & { readonly pullRequestReview: { readonly id: string } | null }
            >;
          };
        }>;
      };
      readonly comments: { readonly nodes: ReadonlyArray<GraphQLComment> };
      readonly reviews: {
        readonly nodes: ReadonlyArray<{
          readonly id: string;
          readonly body: string;
          readonly state: string;
          readonly submittedAt: string | null;
          readonly author: GraphQLPerson | null;
        }>;
      };
      /** A request for a team holds no login, so it comes as an empty object. */
      readonly reviewRequests: {
        readonly nodes: ReadonlyArray<{
          readonly requestedReviewer: Partial<GraphQLPerson> | null;
        }>;
      };
      readonly latestReviews: {
        readonly nodes: ReadonlyArray<{
          readonly isMinimized: boolean;
          readonly author: GraphQLPerson | null;
        }>;
      };
      readonly latestOpinionatedReviews: {
        readonly nodes: ReadonlyArray<{
          readonly state: string;
          readonly isMinimized: boolean;
          readonly author: GraphQLPerson | null;
          readonly commit: { readonly oid: string } | null;
        }>;
      };
    };
  };
}

/** One file of the REST files list. */
export interface RestFile {
  readonly path: string;
  readonly additions: number;
  readonly deletions: number;
  readonly patch: string | null;
}

const GHOST: GitHubPerson = { login: "ghost", avatarUrl: "" };

const toPerson = (person: GraphQLPerson | null): GitHubPerson => person ?? GHOST;

const toComment = (comment: GraphQLComment) => ({
  id: comment.id,
  author: toPerson(comment.author),
  body: comment.body,
  createdAt: Date.parse(comment.createdAt),
});

/** Maps GitHub's check rollup to the one icon that the row shows. */
const toChecks = (state: string | undefined): PullRequest["checks"] => {
  if (state === undefined) {
    return null;
  }

  if (state === "SUCCESS") {
    return "passed";
  }

  if (state === "FAILURE" || state === "ERROR") {
    return "failed";
  }

  return "running";
};

const REVIEW_STATES: Record<string, PullRequestConversationItem["reviewState"]> = {
  APPROVED: "approved",
  CHANGES_REQUESTED: "changes_requested",
  COMMENTED: "commented",
};

const STATES = { OPEN: "open", CLOSED: "closed", MERGED: "merged" } as const;

/** The verdicts that give a reviewer a ring. A dismissed review counts as none. */
const REVIEWER_STATES: Record<string, PullRequestReviewer["state"]> = {
  APPROVED: "approved",
  CHANGES_REQUESTED: "changes_requested",
};

/** A later comment-only review does not undo an approval, so only these two states count. */
const VIEWER_REVIEWS: Record<string, PullRequest["viewerReview"]> = {
  APPROVED: "approved",
  CHANGES_REQUESTED: "changes_requested",
};

/**
 * Lists the people asked to review and the people who reviewed, each once and without the author,
 * as t3code does: the requested ones first, then the reviewers in GitHub's order. A hidden review
 * does not count. A new request asks for a new review, so it clears the earlier verdict.
 */
const toReviewers = (pull: PullRequestData["repository"]["pullRequest"]): PullRequestReviewer[] => {
  const author = pull.author?.login;
  const requested = pull.reviewRequests.nodes.flatMap(({ requestedReviewer }) =>
    requestedReviewer?.login === undefined
      ? []
      : [{ login: requestedReviewer.login, avatarUrl: requestedReviewer.avatarUrl ?? "" }],
  );
  const reviewed = pull.latestReviews.nodes.flatMap((review) =>
    review.isMinimized || review.author === null ? [] : [review.author],
  );
  const verdicts = new Map(
    pull.latestOpinionatedReviews.nodes
      .filter((review) => !review.isMinimized && review.author !== null)
      .map((review) => [review.author!.login, review]),
  );
  const reviewers = new Map<string, PullRequestReviewer>();

  for (const person of requested) {
    reviewers.set(person.login, { person, state: null, stale: false });
  }

  for (const person of reviewed) {
    if (reviewers.has(person.login)) {
      continue;
    }

    const verdict = verdicts.get(person.login);
    const state = REVIEWER_STATES[verdict?.state ?? ""] ?? null;
    reviewers.set(person.login, {
      person,
      state,
      stale: state !== null && verdict?.commit?.oid !== pull.headRefOid,
    });
  }

  reviewers.delete(author ?? "");

  return [...reviewers.values()];
};

/** Builds the lightweight pull request summary that inline cards and links show. */
export const toPullRequestSummary = (
  ref: PullRequestRef,
  data: PullRequestSummaryData,
): PullRequestSummary => {
  const pull = data.repository.pullRequest;
  const author = toPerson(pull.author);

  return {
    ref,
    url: pull.url,
    title: pull.title,
    body: pull.body,
    branch: pull.headRefName,
    state: STATES[pull.state],
    checks: toChecks(pull.commits.nodes[0]?.commit.statusCheckRollup?.state),
    additions: pull.additions,
    deletions: pull.deletions,
    author,
    createdAt: Date.parse(pull.createdAt),
    viewerIsAuthor: author.login === data.viewer.login,
    viewerReview: VIEWER_REVIEWS[pull.viewerLatestReview?.state ?? ""] ?? null,
    files: pull.files.nodes.map(({ path, additions, deletions }) => ({
      path,
      additions,
      deletions,
    })),
  };
};

/** Builds the pull request that the clients show from GitHub's two answers. */
export const toPullRequest = (
  ref: PullRequestRef,
  data: PullRequestData,
  restFiles: ReadonlyArray<RestFile>,
): PullRequest => {
  const pull = data.repository.pullRequest;
  const author = toPerson(pull.author);
  const viewed = new Set(
    pull.files.nodes.filter((file) => file.viewerViewedState === "VIEWED").map((file) => file.path),
  );

  const threads = pull.reviewThreads.nodes.map((thread) => ({
    id: thread.id,
    path: thread.path,
    line: thread.line,
    side: thread.diffSide,
    resolved: thread.isResolved,
    resolvedBy: thread.resolvedBy?.login ?? null,
    outdated: thread.isOutdated,
    comments: thread.comments.nodes.map(toComment),
  }));

  /** Lists the threads that a review opened, so the conversation can link to each one. */
  const lineCommentsOf = (reviewId: string) =>
    pull.reviewThreads.nodes
      .filter((thread) => thread.comments.nodes[0]?.pullRequestReview?.id === reviewId)
      .map((thread) => ({
        threadId: thread.id,
        path: thread.path,
        line: thread.line ?? thread.originalLine,
      }));

  const reviews = pull.reviews.nodes.flatMap((review): PullRequestConversationItem[] => {
    const lineComments = lineCommentsOf(review.id);

    // A pending review is not posted yet, and an empty review without line comments says nothing.
    if (review.submittedAt === null || (review.body.trim() === "" && lineComments.length === 0)) {
      return [];
    }

    return [
      {
        id: review.id,
        author: toPerson(review.author),
        body: review.body,
        createdAt: Date.parse(review.submittedAt),
        kind: "review",
        reviewState: REVIEW_STATES[review.state] ?? "commented",
        lineComments,
      },
    ];
  });

  const comments = pull.comments.nodes.map((comment): PullRequestConversationItem => ({
    ...toComment(comment),
    kind: "comment",
  }));

  const viewerReview = VIEWER_REVIEWS[pull.viewerLatestReview?.state ?? ""] ?? null;

  return {
    ref,
    url: pull.url,
    title: pull.title,
    body: pull.body,
    branch: pull.headRefName,
    state: STATES[pull.state],
    checks: toChecks(pull.commits.nodes[0]?.commit.statusCheckRollup?.state),
    additions: pull.additions,
    deletions: pull.deletions,
    author,
    createdAt: Date.parse(pull.createdAt),
    viewerIsAuthor: author.login === data.viewer.login,
    viewerReview,
    files: restFiles.map((file): PullRequestFile => ({ ...file, viewed: viewed.has(file.path) })),
    threads,
    conversation: [...comments, ...reviews].sort((a, b) => a.createdAt - b.createdAt),
    reviewers: toReviewers(pull),
  };
};

/**
 * Runs `gh` with the server's login, and gives it `input` on stdin. A failed run fails with gh's own
 * message.
 */
const gh = async (args: ReadonlyArray<string>, input?: string) => {
  let child: Bun.Subprocess<"ignore" | Blob, "pipe", "pipe">;
  try {
    child = Bun.spawn(["gh", ...args], {
      stdin: input === undefined ? "ignore" : new Blob([input]),
      stdout: "pipe",
      stderr: "pipe",
    });
  } catch {
    throw new GitHubError({
      message:
        "The GitHub CLI (gh) is not installed on the server. Install it and run gh auth login.",
    });
  }

  const [out, err, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);

  if (code !== 0) {
    throw new GitHubError({ message: err.trim().replace(/^gh: /, "") || `gh failed (${code})` });
  }

  return out;
};

/** Runs a GraphQL query or mutation. Each variable goes as its own argument, so no shell reads it. */
const graphql = async <T>(query: string, variables: Record<string, string | number>) => {
  const args = Object.entries(variables).flatMap(([name, value]) =>
    typeof value === "number" ? ["-F", `${name}=${value}`] : ["-f", `${name}=${value}`],
  );
  const answer = JSON.parse(await gh(["api", "graphql", "-f", `query=${query}`, ...args])) as {
    readonly data: T;
  };

  return answer.data;
};

const refVariables = (ref: PullRequestRef) => ({
  owner: ref.owner,
  repo: ref.repo,
  number: ref.number,
});

/**
 * Reads every page of the files of a summary, and gives the first answer with all the files. The
 * inline card counts the files and their lines, so a pull request with more than 100 files must
 * not stop at the first page.
 */
export const readPullRequestSummaryPages = async (
  readPage: (after: string | null) => Promise<PullRequestSummaryData>,
): Promise<PullRequestSummaryData> => {
  const first = await readPage(null);
  const files = [...first.repository.pullRequest.files.nodes];
  let pageInfo = first.repository.pullRequest.files.pageInfo;

  while (pageInfo.hasNextPage && pageInfo.endCursor !== null) {
    const next = await readPage(pageInfo.endCursor);
    files.push(...next.repository.pullRequest.files.nodes);
    pageInfo = next.repository.pullRequest.files.pageInfo;
  }

  return {
    ...first,
    repository: {
      pullRequest: { ...first.repository.pullRequest, files: { pageInfo, nodes: files } },
    },
  };
};

/** Reads only the metadata and file stats of a pull request, without patches or threads. */
export const getPullRequestSummary = async (ref: PullRequestRef) =>
  toPullRequestSummary(
    ref,
    await readPullRequestSummaryPages((after) =>
      graphql<PullRequestSummaryData>(PULL_REQUEST_SUMMARY_QUERY, {
        ...refVariables(ref),
        ...(after === null ? {} : { after }),
      }),
    ),
  );

/** Reads a pull request with its files, threads and conversation. */
export const getPullRequest = async (ref: PullRequestRef) => {
  const [data, files] = await Promise.all([
    graphql<PullRequestData>(PULL_REQUEST_QUERY, refVariables(ref)),
    gh([
      "api",
      "--paginate",
      `repos/${ref.owner}/${ref.repo}/pulls/${ref.number}/files`,
      "--jq",
      ".[] | {path: .filename, additions, deletions, patch}",
    ]),
  ]);
  const restFiles = files
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => {
      const file = JSON.parse(line) as RestFile;

      return { ...file, patch: file.patch ?? null };
    });

  return toPullRequest(ref, data, restFiles);
};

/** Finds the node id of a pull request, which each mutation names. */
const pullRequestId = async (ref: PullRequestRef) => {
  const data = await graphql<{ repository: { pullRequest: { id: string } } }>(
    `
      query ($owner: String!, $repo: String!, $number: Int!) {
        repository(owner: $owner, name: $repo) {
          pullRequest(number: $number) {
            id
          }
        }
      }
    `,
    refVariables(ref),
  );

  return data.repository.pullRequest.id;
};

/** Each write posts at once, without a pending review, and answers with the updated pull request. */
export const replyToThread = async (ref: PullRequestRef, threadId: string, body: string) => {
  await graphql(
    `
      mutation ($threadId: ID!, $body: String!) {
        addPullRequestReviewThreadReply(
          input: { pullRequestReviewThreadId: $threadId, body: $body }
        ) {
          clientMutationId
        }
      }
    `,
    { threadId, body },
  );

  return getPullRequest(ref);
};

export const resolveThread = async (ref: PullRequestRef, threadId: string) => {
  await graphql(
    `
      mutation ($threadId: ID!) {
        resolveReviewThread(input: { threadId: $threadId }) {
          clientMutationId
        }
      }
    `,
    { threadId },
  );

  return getPullRequest(ref);
};

export const commentOnPullRequest = async (ref: PullRequestRef, body: string) => {
  await graphql(
    `
      mutation ($subjectId: ID!, $body: String!) {
        addComment(input: { subjectId: $subjectId, body: $body }) {
          clientMutationId
        }
      }
    `,
    { subjectId: await pullRequestId(ref), body },
  );

  return getPullRequest(ref);
};

export const reviewPullRequest = async (
  ref: PullRequestRef,
  event: "approve" | "request_changes",
  body: string,
) => {
  await graphql(
    `
      mutation ($pullRequestId: ID!, $event: PullRequestReviewEvent!, $body: String!) {
        addPullRequestReview(input: { pullRequestId: $pullRequestId, event: $event, body: $body }) {
          clientMutationId
        }
      }
    `,
    {
      pullRequestId: await pullRequestId(ref),
      event: event === "approve" ? "APPROVE" : "REQUEST_CHANGES",
      body,
    },
  );

  return getPullRequest(ref);
};

const REVIEW_EVENTS = {
  approve: "APPROVE",
  request_changes: "REQUEST_CHANGES",
  comment: "COMMENT",
} as const;

/** Builds the REST body of a review with comments on lines of the diff. */
export const reviewSubmission = (
  event: keyof typeof REVIEW_EVENTS,
  body: string,
  comments: ReadonlyArray<PullRequestReviewComment>,
) => ({
  event: REVIEW_EVENTS[event],
  body,
  comments: comments.map(({ path, line, side, startLine, startSide, body }) => ({
    path,
    line,
    side,
    // GitHub refuses a range that starts where it ends, so one line goes without a start.
    ...(startLine === undefined || (startLine === line && startSide === side)
      ? {}
      : { start_line: startLine, start_side: startSide }),
    body,
  })),
});

/**
 * Sends a review with comments on lines of the diff, as one REST call. The comments are JSON, so
 * they go on stdin and no shell reads them.
 */
export const submitReview = async (
  ref: PullRequestRef,
  event: keyof typeof REVIEW_EVENTS,
  body: string,
  comments: ReadonlyArray<PullRequestReviewComment>,
) => {
  await gh(
    [
      "api",
      "--method",
      "POST",
      `repos/${ref.owner}/${ref.repo}/pulls/${ref.number}/reviews`,
      "--input",
      "-",
    ],
    JSON.stringify(reviewSubmission(event, body, comments)),
  );

  return getPullRequest(ref);
};

/**
 * Marks one file of a pull request as viewed or not viewed on GitHub without re-fetching the pull
 * request and its diff patches.
 */
export const markFileViewed = async (ref: PullRequestRef, path: string, viewed: boolean) => {
  const mutation = viewed ? "markFileAsViewed" : "unmarkFileAsViewed";

  await graphql(
    `mutation($pullRequestId: ID!, $path: String!) { ${mutation}(input: { pullRequestId: $pullRequestId, path: $path }) { clientMutationId } }`,
    { pullRequestId: await pullRequestId(ref), path },
  );

  return { path, viewed };
};

export const setFileViewed = async (ref: PullRequestRef, path: string, viewed: boolean) => {
  await markFileViewed(ref, path, viewed);

  return getPullRequest(ref);
};

/**
 * Lists the people who can be asked to review, without the author. GitHub's assignable users need no
 * push or org rights to read, as in t3code. A large repository lists only its first 100.
 */
export const listReviewerCandidates = async (ref: PullRequestRef) => {
  const data = await graphql<{
    repository: {
      assignableUsers: { nodes: ReadonlyArray<GraphQLPerson> };
      pullRequest: { author: GraphQLPerson | null };
    };
  }>(
    `
      query ($owner: String!, $repo: String!, $number: Int!) {
        repository(owner: $owner, name: $repo) {
          assignableUsers(first: 100) {
            nodes {
              login
              avatarUrl
            }
          }
          pullRequest(number: $number) {
            author {
              login
              avatarUrl
            }
          }
        }
      }
    `,
    refVariables(ref),
  );
  const author = data.repository.pullRequest.author?.login;

  return data.repository.assignableUsers.nodes.filter((person) => person.login !== author);
};

/** Asks a person to review, through the REST call that t3code also uses. */
export const requestReviewer = async (ref: PullRequestRef, login: string) => {
  await gh([
    "api",
    "--method",
    "POST",
    `repos/${ref.owner}/${ref.repo}/pulls/${ref.number}/requested_reviewers`,
    "-f",
    `reviewers[]=${login}`,
  ]);

  return getPullRequest(ref);
};
