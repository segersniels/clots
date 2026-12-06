import { expect, test } from "bun:test";

import { toPullRequest, type PullRequestData } from "./PullRequests.ts";

const mara = { login: "mara", avatarUrl: "https://avatars/mara" };
const me = { login: "me", avatarUrl: "https://avatars/me" };
const ref = { owner: "o", repo: "r", number: 7 };

/** Builds GitHub's answer for a pull request by mara, with one review that opened one thread. */
const data = (changes: Partial<PullRequestData["repository"]["pullRequest"]> = {}) =>
  ({
    viewer: { login: "me" },
    repository: {
      pullRequest: {
        id: "PR_1",
        url: "https://github.com/o/r/pull/7",
        title: "Fix it",
        body: "Body",
        state: "OPEN",
        headRefName: "fix",
        additions: 5,
        deletions: 2,
        author: mara,
        viewerLatestReview: null,
        commits: { nodes: [{ commit: { statusCheckRollup: { state: "PENDING" } } }] },
        files: { nodes: [{ path: "a.ts", viewerViewedState: "VIEWED" }] },
        reviewThreads: {
          nodes: [
            {
              id: "T1",
              path: "a.ts",
              line: null,
              originalLine: 12,
              diffSide: "RIGHT",
              isResolved: true,
              isOutdated: true,
              resolvedBy: { login: "mara" },
              comments: {
                nodes: [
                  {
                    id: "C1",
                    body: "Nit",
                    createdAt: "2026-12-06T10:00:00Z",
                    author: me,
                    pullRequestReview: { id: "R1" },
                  },
                ],
              },
            },
          ],
        },
        comments: {
          nodes: [{ id: "IC1", body: "Later", createdAt: "2026-12-06T12:00:00Z", author: null }],
        },
        reviews: {
          nodes: [
            {
              id: "R1",
              body: "",
              state: "COMMENTED",
              submittedAt: "2026-12-06T10:00:00Z",
              author: me,
            },
            {
              id: "R2",
              body: "",
              state: "APPROVED",
              submittedAt: "2026-12-06T11:00:00Z",
              author: me,
            },
            { id: "R3", body: "Draft", state: "PENDING", submittedAt: null, author: me },
          ],
        },
        ...changes,
      },
    },
  }) satisfies PullRequestData;

const files = [
  { path: "a.ts", additions: 3, deletions: 1, patch: "@@ -1 +1 @@" },
  { path: "b.png", additions: 0, deletions: 0, patch: null },
];

test("builds the pull request that the clients show", () => {
  const pull = toPullRequest(ref, data(), files);

  expect(pull).toMatchObject({
    ref,
    branch: "fix",
    state: "open",
    checks: "running",
    viewerIsAuthor: false,
    viewerReview: null,
    files: [
      { path: "a.ts", viewed: true, patch: "@@ -1 +1 @@" },
      { path: "b.png", viewed: false, patch: null },
    ],
    threads: [
      {
        id: "T1",
        line: null,
        side: "RIGHT",
        resolved: true,
        resolvedBy: "mara",
        outdated: true,
        comments: [{ id: "C1", author: me, body: "Nit" }],
      },
    ],
  });
});

test("the conversation holds comments and reviews with something to say, oldest first", () => {
  const pull = toPullRequest(ref, data(), files);

  // The empty approval and the pending review say nothing, and a deleted account shows as ghost.
  expect(
    pull.conversation.map(({ id, kind, reviewState, lineComments, author }) => ({
      id,
      kind,
      reviewState,
      lineComments,
      author: author.login,
    })),
  ).toEqual([
    {
      id: "R1",
      kind: "review",
      reviewState: "commented",
      lineComments: [{ threadId: "T1", path: "a.ts", line: 12 }],
      author: "me",
    },
    {
      id: "IC1",
      kind: "comment",
      reviewState: undefined,
      lineComments: undefined,
      author: "ghost",
    },
  ]);
});

test("maps the states that decide the review buttons and the checks icon", () => {
  const merged = toPullRequest(
    ref,
    data({
      state: "MERGED",
      author: me,
      viewerLatestReview: { state: "CHANGES_REQUESTED" },
      commits: { nodes: [{ commit: { statusCheckRollup: null } }] },
    }),
    [],
  );

  expect(merged).toMatchObject({
    state: "merged",
    viewerIsAuthor: true,
    viewerReview: "changes_requested",
    checks: null,
  });
  expect(
    ["SUCCESS", "FAILURE", "ERROR", "EXPECTED"].map(
      (state) =>
        toPullRequest(
          ref,
          data({ commits: { nodes: [{ commit: { statusCheckRollup: { state } } }] } }),
          [],
        ).checks,
    ),
  ).toEqual(["passed", "failed", "failed", "running"]);
  expect(
    toPullRequest(ref, data({ viewerLatestReview: { state: "COMMENTED" } }), []).viewerReview,
  ).toBeNull();
});
