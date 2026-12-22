import {
  GitHubError,
  type GitHubPerson,
  type PullRequest,
  type PullRequestRef,
  type PullRequestReviewComment,
  type PullRequestSummary,
} from "@clots/contracts";
import { Effect } from "effect";

const MINUTE_MS = 60_000;

/** The one pull request of the demo. It does not exist on GitHub. */
export const DEMO_PULL_REQUEST: PullRequestRef = { owner: "clots-demo", repo: "notes", number: 12 };

/** The link that a bot writes. The app shows it as a row that opens the pull request. */
export const DEMO_PULL_REQUEST_LINK = "https://github.com/clots-demo/notes/pull/12";

/** Builds a person of the demo, with a generated GitHub avatar. */
const person = (login: string): GitHubPerson => ({
  login,
  avatarUrl: `https://github.com/identicons/${login}.png`,
});

/** The visitor, as GitHub would show them. */
const VISITOR = person("you");

const SEARCH_PATCH = `@@ -0,0 +1,9 @@
+import type { Note } from "./notes";
+
+/** Finds the notes that hold every word of the query. */
+export const searchNotes = (notes: Note[], query: string) => {
+  const words = query.toLowerCase().split(" ");
+
+  return notes.filter((note) =>
+    words.every((word) => note.text.toLowerCase().includes(word)));
+};`;

const LIST_PATCH = `@@ -1,10 +1,14 @@
+import { useState } from "react";
 import { NoteRow } from "./NoteRow";
+import { searchNotes } from "./search";
 
 export function NotesList({ notes }) {
+  const [query, setQuery] = useState("");
+
   return (
     <List>
-      {notes.map((note) => (
+      <SearchField value={query} onChange={setQuery} />
+      {searchNotes(notes, query).map((note) => (
         <NoteRow key={note.id} note={note} />
       ))}
     </List>
   );`;

const TEST_PATCH = `@@ -0,0 +1,5 @@
+import { searchNotes } from "./search";
+
+test("finds a note by two words", () => {
+  expect(searchNotes(notes, "milk list")).toHaveLength(1);
+});`;

/** Builds the pull request as a new visitor finds it. */
export const makePullRequest = (now: number): PullRequest => ({
  ref: DEMO_PULL_REQUEST,
  // The pull request has no page on GitHub, so its button opens the project of the app.
  url: "https://github.com/segersniels/clots",
  title: "Add search to the notes list",
  body: "Adds a search field above the notes. It finds the notes that hold **every word** of the query.\n\n- New `searchNotes` helper\n- A test for a search with two words\n\n*This pull request is part of the clots demo.*",
  branch: "search-notes",
  state: "open",
  checks: "passed",
  additions: 20,
  deletions: 1,
  author: person("alex-clots-demo"),
  createdAt: now - 180 * MINUTE_MS,
  viewerIsAuthor: false,
  viewerReview: null,
  files: [
    { path: "src/search.ts", additions: 9, deletions: 0, patch: SEARCH_PATCH, viewed: false },
    { path: "src/NotesList.tsx", additions: 6, deletions: 1, patch: LIST_PATCH, viewed: false },
    { path: "src/search.test.ts", additions: 5, deletions: 0, patch: TEST_PATCH, viewed: false },
  ],
  threads: [
    {
      id: "thread-1",
      path: "src/search.ts",
      line: 5,
      side: "RIGHT",
      resolved: false,
      resolvedBy: null,
      outdated: false,
      comments: [
        {
          id: "comment-1",
          author: person("sam-clots-demo"),
          body: "Two spaces in a row give an empty word here. Can we split on `/\\s+/`?",
          createdAt: now - 95 * MINUTE_MS,
        },
      ],
    },
  ],
  conversation: [
    {
      id: "comment-2",
      kind: "comment",
      author: person("alex-clots-demo"),
      body: "Ready for a review. The search field is the only change in the UI.",
      createdAt: now - 120 * MINUTE_MS,
    },
  ],
  reviewers: [{ person: person("sam-clots-demo"), state: null, stale: false }],
});

/** The people who can review the pull request. */
export const REVIEWER_CANDIDATES = [person("sam-clots-demo"), person("robin-clots-demo"), VISITOR];

/** Refuses a pull request that the demo does not have, such as one from a link that the visitor typed. */
export const requireDemoPullRequest = ({
  owner,
  repo,
  number,
}: PullRequestRef): Effect.Effect<void, GitHubError> =>
  owner === DEMO_PULL_REQUEST.owner &&
  repo === DEMO_PULL_REQUEST.repo &&
  number === DEMO_PULL_REQUEST.number
    ? Effect.void
    : Effect.fail(
        new GitHubError({ message: "The demo has one pull request: clots-demo/notes#12." }),
      );

/** Leaves out what an inline row does not show. */
export const summaryOf = ({
  threads: _threads,
  conversation: _conversation,
  reviewers: _reviewers,
  files,
  ...summary
}: PullRequest): PullRequestSummary => ({
  ...summary,
  files: files.map(({ path, additions, deletions }) => ({ path, additions, deletions })),
});

/** Adds a comment of the visitor to the pull request itself. */
export const withComment = (pullRequest: PullRequest, body: string, now: number): PullRequest => ({
  ...pullRequest,
  conversation: [
    ...pullRequest.conversation,
    { id: crypto.randomUUID(), kind: "comment", author: VISITOR, body, createdAt: now },
  ],
});

/** Adds a reply of the visitor to a review thread. */
export const withThreadReply = (
  pullRequest: PullRequest,
  threadId: string,
  body: string,
  now: number,
): PullRequest => ({
  ...pullRequest,
  threads: pullRequest.threads.map((thread) =>
    thread.id === threadId
      ? {
          ...thread,
          comments: [
            ...thread.comments,
            { id: crypto.randomUUID(), author: VISITOR, body, createdAt: now },
          ],
        }
      : thread,
  ),
});

export const withResolvedThread = (pullRequest: PullRequest, threadId: string): PullRequest => ({
  ...pullRequest,
  threads: pullRequest.threads.map((thread) =>
    thread.id === threadId ? { ...thread, resolved: true, resolvedBy: VISITOR.login } : thread,
  ),
});

/** Adds a review of the visitor, with a new thread for each comment on a line. */
export const withReview = (
  pullRequest: PullRequest,
  event: "approve" | "request_changes" | "comment",
  body: string,
  comments: ReadonlyArray<PullRequestReviewComment>,
  now: number,
): PullRequest => {
  const verdicts = {
    approve: "approved",
    request_changes: "changes_requested",
    comment: null,
  } as const;
  const verdict = verdicts[event];
  const threads = comments.map((comment) => ({
    id: crypto.randomUUID(),
    path: comment.path,
    line: comment.line,
    side: comment.side,
    resolved: false,
    resolvedBy: null,
    outdated: false,
    comments: [{ id: crypto.randomUUID(), author: VISITOR, body: comment.body, createdAt: now }],
  }));
  const others = (pullRequest.reviewers ?? []).filter(
    (reviewer) => reviewer.person.login !== VISITOR.login,
  );

  return {
    ...pullRequest,
    viewerReview: verdict ?? pullRequest.viewerReview,
    threads: [...pullRequest.threads, ...threads],
    reviewers:
      verdict === null
        ? (pullRequest.reviewers ?? [])
        : [...others, { person: VISITOR, state: verdict, stale: false }],
    conversation: [
      ...pullRequest.conversation,
      {
        id: crypto.randomUUID(),
        kind: "review",
        author: VISITOR,
        body,
        createdAt: now,
        reviewState: verdict ?? "commented",
        lineComments: threads.map(({ id, path, line }) => ({ threadId: id, path, line })),
      },
    ],
  };
};

export const withReviewer = (pullRequest: PullRequest, login: string): PullRequest => {
  const reviewers = pullRequest.reviewers ?? [];

  return reviewers.some((reviewer) => reviewer.person.login === login)
    ? pullRequest
    : {
        ...pullRequest,
        reviewers: [...reviewers, { person: person(login), state: null, stale: false }],
      };
};

export const withViewedFile = (
  pullRequest: PullRequest,
  path: string,
  viewed: boolean,
): PullRequest => ({
  ...pullRequest,
  files: pullRequest.files.map((file) => (file.path === path ? { ...file, viewed } : file)),
});
