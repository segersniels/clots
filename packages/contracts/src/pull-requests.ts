import { Schema } from "effect";

/** Names a pull request on GitHub, such as `segersniels/clots#12`. */
export const PullRequestRef = Schema.Struct({
  owner: Schema.String,
  repo: Schema.String,
  number: Schema.Number,
});
export type PullRequestRef = typeof PullRequestRef.Type;

/** A person on GitHub. */
export const GitHubPerson = Schema.Struct({ login: Schema.String, avatarUrl: Schema.String });
export type GitHubPerson = typeof GitHubPerson.Type;

/** A comment in a review thread or in the conversation of a pull request. */
export const PullRequestComment = Schema.Struct({
  id: Schema.String,
  author: GitHubPerson,
  body: Schema.String,
  createdAt: Schema.Number,
  /** The bot whose tool posted the comment, when clots knows it. */
  botId: Schema.optional(Schema.String),
});
export type PullRequestComment = typeof PullRequestComment.Type;

/** A file changed by a pull request, without its diff patch or viewed state. */
export const PullRequestFileSummary = Schema.Struct({
  path: Schema.String,
  additions: Schema.Number,
  deletions: Schema.Number,
});
export type PullRequestFileSummary = typeof PullRequestFileSummary.Type;

export const PullRequestFile = Schema.Struct({
  ...PullRequestFileSummary.fields,
  /** The unified diff of the file. GitHub sends none for a binary or a very large file. */
  patch: Schema.NullOr(Schema.String),
  /** The operator marked the file as viewed on GitHub. */
  viewed: Schema.Boolean,
});
export type PullRequestFile = typeof PullRequestFile.Type;

/** A thread of comments on a line of a file. */
export const PullRequestThread = Schema.Struct({
  id: Schema.String,
  path: Schema.String,
  /** The line of the comment: in the new file on the "RIGHT" side, in the old file on the "LEFT" side. It is `null` when a later commit moved the code away. */
  line: Schema.NullOr(Schema.Number),
  side: Schema.Literals(["LEFT", "RIGHT"]),
  resolved: Schema.Boolean,
  /** The login of the person who resolved the thread. */
  resolvedBy: Schema.NullOr(Schema.String),
  outdated: Schema.Boolean,
  comments: Schema.Array(PullRequestComment),
});
export type PullRequestThread = typeof PullRequestThread.Type;

export const ReviewState = Schema.Literals(["approved", "changes_requested", "commented"]);
export type ReviewState = typeof ReviewState.Type;

/** A comment on the pull request itself, or the body of a review. */
export const PullRequestConversationItem = Schema.Struct({
  ...PullRequestComment.fields,
  kind: Schema.Literals(["comment", "review"]),
  reviewState: Schema.optional(ReviewState),
  /** The line comments of a review, so the conversation can link to their threads. */
  lineComments: Schema.optional(
    Schema.Array(
      Schema.Struct({
        threadId: Schema.String,
        path: Schema.String,
        line: Schema.NullOr(Schema.Number),
      }),
    ),
  ),
});
export type PullRequestConversationItem = typeof PullRequestConversationItem.Type;

/** A person asked to review the pull request, or one who reviewed it, with their latest verdict. */
export const PullRequestReviewer = Schema.Struct({
  person: GitHubPerson,
  /** The latest approval or change request. It is `null` while the review is requested, or after only comments. */
  state: Schema.NullOr(Schema.Literals(["approved", "changes_requested"])),
  /** The verdict was given on an earlier commit than the head of the pull request. */
  stale: Schema.Boolean,
});
export type PullRequestReviewer = typeof PullRequestReviewer.Type;

/**
 * A comment on lines of the diff, sent with a review. `side` is RIGHT for a new or unchanged line and
 * LEFT for a deleted one. A range adds where it starts.
 */
export const PullRequestReviewComment = Schema.Struct({
  path: Schema.String,
  line: Schema.Number,
  side: Schema.Literals(["LEFT", "RIGHT"]),
  startLine: Schema.optional(Schema.Number),
  startSide: Schema.optional(Schema.Literals(["LEFT", "RIGHT"])),
  body: Schema.String,
});
export type PullRequestReviewComment = typeof PullRequestReviewComment.Type;

/**
 * The metadata and file stats of a pull request shown by inline cards and links, without unified
 * diff patches, review threads, conversation comments or reviewers.
 */
export const PullRequestSummary = Schema.Struct({
  ref: PullRequestRef,
  url: Schema.String,
  title: Schema.String,
  /** The description, in markdown. */
  body: Schema.String,
  branch: Schema.String,
  state: Schema.Literals(["open", "merged", "closed"]),
  /** The result of the checks on the last commit. It is `null` when the pull request has no checks. */
  checks: Schema.NullOr(Schema.Literals(["passed", "failed", "running"])),
  additions: Schema.Number,
  deletions: Schema.Number,
  /** The person who opened the pull request. An older server sends none. */
  author: Schema.optional(GitHubPerson),
  /** When the pull request was opened, in milliseconds. An older server sends none. */
  createdAt: Schema.optional(Schema.Number),
  /** The operator opened the pull request, so GitHub does not let them review it. */
  viewerIsAuthor: Schema.Boolean,
  /** The latest review of the operator that approved or requested changes. */
  viewerReview: Schema.NullOr(Schema.Literals(["approved", "changes_requested"])),
  /** The changed files with their paths and line counts, without patches. */
  files: Schema.Array(PullRequestFileSummary),
});
export type PullRequestSummary = typeof PullRequestSummary.Type;

export const PullRequest = Schema.Struct({
  ...PullRequestSummary.fields,
  files: Schema.Array(PullRequestFile),
  threads: Schema.Array(PullRequestThread),
  /** The comments and reviews with a body, oldest first. */
  conversation: Schema.Array(PullRequestConversationItem),
  /** The reviewers, without the author. An older server sends none. */
  reviewers: Schema.optional(Schema.Array(PullRequestReviewer)),
});
export type PullRequest = typeof PullRequest.Type;

/** A call to GitHub failed. The message is GitHub's or gh's own, so a client can show it as it is. */
export class GitHubError extends Schema.TaggedError<GitHubError>()("GitHubError", {
  message: Schema.String,
}) {}
