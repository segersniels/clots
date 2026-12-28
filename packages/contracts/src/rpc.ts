import { Schema } from "effect";
import { Rpc, RpcGroup } from "effect/rpc";

import {
  ApprovalDecision,
  Bot,
  BotColor,
  BotId,
  BotShape,
  BotModel,
  BotSummary,
  CredentialValues,
  LoginDecision,
  LoginSource,
  Message,
  Project,
  ProjectList,
  RoutinePlace,
  Schedule,
  Skill,
  ThreadEvent,
  Upload,
  ClientDiagnostics,
} from "./domain.ts";
import {
  GitHubError,
  GitHubPerson,
  PullRequest,
  PullRequestRef,
  PullRequestReviewComment,
  PullRequestSummary,
} from "./pull-requests.ts";

/** The path of the RPC WebSocket on the clots server. */
export const RPC_PATH = "/rpc";

/** The path prefix of an attachment: `GET /attachments/<botId>/<attachmentId>` and `POST /attachments/<botId>`. */
export const ATTACHMENTS_PATH = "/attachments";

/** The path of a file that a bot shows in its reply, such as a screenshot: `/files/<botId>?path=<absolute path>`. */
export const BOT_FILES_PATH = "/files";

/** The path where a server describes itself over plain HTTP, so another server can check its address before a link. */
export const SERVER_PATH = "/server";

/** The path prefix of a bot's browser stream WebSocket: `/browser/<botId>`. */
export const BROWSER_STREAM_PATH = "/browser";

export class BotNotFound extends Schema.TaggedError<BotNotFound>()("BotNotFound", {
  botId: BotId,
}) {}

/** A skill save or delete failed: the name is not a valid folder name, is taken by another skill of the bot, or names no skill. */
export class InvalidSkill extends Schema.TaggedError<InvalidSkill>()("InvalidSkill", {
  name: Schema.String,
  reason: Schema.Literals(["name", "taken", "missing"]),
}) {}

export class InvalidCron extends Schema.TaggedError<InvalidCron>()("InvalidCron", {
  cron: Schema.String,
}) {}

/** A bot has the most clones that it can have, so it cannot make another one. */
export class TooManyClones extends Schema.TaggedError<TooManyClones>()("TooManyClones", {
  max: Schema.Number,
}) {}

/** A clone mirrors its parent, so its instructions, skills and routines cannot change. */
export class CloneIsReadOnly extends Schema.TaggedError<CloneIsReadOnly>()("CloneIsReadOnly", {
  botId: BotId,
}) {}

/** A copy of a login between two bot browsers failed. The message says why, for the operator. */
export class LoginCopyFailed extends Schema.TaggedError<LoginCopyFailed>()("LoginCopyFailed", {
  message: Schema.String,
}) {}

export class UpdateFailed extends Schema.TaggedError<UpdateFailed>()("UpdateFailed", {
  message: Schema.String,
}) {}

/**
 * Linking two servers failed, so nothing is linked. `not_exposed`: a server is not on the tailnet, so the
 * other cannot reach it. `unreachable`: the other server did not answer.
 */
export class LinkFailed extends Schema.TaggedError<LinkFailed>()("LinkFailed", {
  /** `same_server` is a link with the server's own address. */
  reason: Schema.Literals([
    "not_exposed",
    "unreachable",
    "no_answer",
    "other_server",
    "same_server",
  ]),
  /** How long this server waited, for `no_answer`. */
  seconds: Schema.optional(Schema.Number),
  /** The name of the server that answered at the address, for `other_server`. */
  answeredAs: Schema.optional(Schema.String),
}) {}

/** The server's version and the latest release. A client compares the desktop app's version with `latest` itself. */
export const UpdateInfo = Schema.Struct({
  current: Schema.String,
  latest: Schema.optional(Schema.Struct({ version: Schema.String, url: Schema.String })),
  /** The server can install the latest release itself: it is older and runs as an installed service. */
  serverUpdate: Schema.Boolean,
});
export type UpdateInfo = typeof UpdateInfo.Type;

/**
 * How other devices reach the server over Tailscale. `unavailable` means that this build has no
 * sidecar, and `starting` that the sidecar has not reported yet.
 */
export const RemoteAccess = Schema.Struct({
  state: Schema.Literals(["unavailable", "off", "starting", "needs_login", "needs_https", "ready"]),
  /** The Tailscale login link of `needs_login`. It appears a moment after the sidecar starts. */
  authUrl: Schema.optional(Schema.String),
  /** The address of the server on the tailnet, for `ready`. */
  url: Schema.optional(Schema.String),
  /** True when the tailnet requires an admin to approve this device before it can connect. */
  needsApproval: Schema.optional(Schema.Boolean),
  /** True when MagicDNS is also disabled on the tailnet alongside HTTPS certificates. */
  needsMagicDns: Schema.optional(Schema.Boolean),
  /** True while the sidecar is listening and fetching its first Let's Encrypt certificate. */
  provisioningHttps: Schema.optional(Schema.Boolean),
});
export type RemoteAccess = typeof RemoteAccess.Type;

/** A server that this server is linked with. */
export const ServerLink = Schema.Struct({
  /** The normalized tailnet address. It identifies the server. */
  url: Schema.String,
  /** The name that the server reports, or null before it answered once. */
  name: Schema.NullOr(Schema.String),
  online: Schema.Boolean,
});
export type ServerLink = typeof ServerLink.Type;

/** A clots server as it describes itself. */
export const ServerInfo = Schema.Struct({
  /** The machine's host name without its domain, such as `titus`. */
  name: Schema.String,
  /** The normalized tailnet address, when remote access is ready. Another server reaches this one only there. */
  url: Schema.optional(Schema.String),
  links: Schema.Array(ServerLink),
  /** The server can change the directory of a project with `SetProjectDirectory`. An older server leaves it out. */
  setsProjectDirectory: Schema.optional(Schema.Boolean),
  /**
   * The server supports lightweight pull request RPCs (`GetPullRequestSummary` and
   * `MarkPullRequestFileViewed`). An older server leaves it out.
   */
  pullRequestSummaries: Schema.optional(Schema.Boolean),
  /** The server accepts raw binary uploads at `POST /attachments/<botId>`. An older server leaves it out. */
  binaryUploads: Schema.optional(Schema.Boolean),
  /** The server takes `replyToId` on `SendMessage`. An older server leaves it out, and would drop the quote. */
  replies: Schema.optional(Schema.Boolean),
});
export type ServerInfo = typeof ServerInfo.Type;

/** What a server answers at `SERVER_PATH`. */
export const ServerDescriptor = Schema.Struct({
  name: Schema.String,
  /** The normalized tailnet address, when remote access is ready. */
  url: Schema.optional(Schema.String),
});
export type ServerDescriptor = typeof ServerDescriptor.Type;

/** One usage limit of the Claude plan: the 5-hour session, the week, or the week of one model. */
export const UsageWindow = Schema.Struct({
  kind: Schema.Literals(["session", "weekly", "model"]),
  /** The model's name for a `model` window, such as "Fable". */
  model: Schema.NullOr(Schema.String),
  /** The part of the limit that is used, 0 to 100. */
  percent: Schema.Number,
  resetsAt: Schema.NullOr(Schema.Number),
  /** Claude marks the window as close to its limit. */
  critical: Schema.Boolean,
});
export type UsageWindow = typeof UsageWindow.Type;

/** The Claude login of the server, which every bot shares, and the usage limits of its plan. */
export const Account = Schema.Struct({
  /** The person's name from the Claude profile, if Claude Code has one. */
  name: Schema.NullOr(Schema.String),
  email: Schema.NullOr(Schema.String),
  /** The plan for people, such as "Ultra". */
  plan: Schema.String,
  /** The usage limits, or `null` when Claude Code could not tell them. */
  usage: Schema.NullOr(Schema.Array(UsageWindow)),
  /** When the server last asked Claude Code. */
  checkedAt: Schema.Number,
});
export type Account = typeof Account.Type;

/** A message that matches a search of the threads. */
export const MessageHit = Schema.Struct({
  botId: BotId,
  messageId: Schema.String,
  /** The message's place in its thread, so a thread can open around it. */
  sequence: Schema.Number,
  text: Schema.String,
  createdAt: Schema.Number,
});
export type MessageHit = typeof MessageHit.Type;

/** A Claude Code skill of one bot. Only that bot loads it. A template gives a new bot its first ones, and the bot and the operator edit them. */
export const BotSkill = Schema.Struct({
  /** The skill's folder name, such as `launch-posts`. */
  name: Schema.String,
  /** When Claude Code loads the skill, such as "When something ships." */
  description: Schema.String,
  body: Schema.String,
});
export type BotSkill = typeof BotSkill.Type;

export class ProjectDirectoryNotFound extends Schema.TaggedError<ProjectDirectoryNotFound>()(
  "ProjectDirectoryNotFound",
  { directory: Schema.String },
) {}

/**
 * A navigation from the take-over toolbar. `open` takes a URL as its target, `tab` and `closeTab` a
 * tab id from the stream, and `stop` the target id of the page that loads. `newTab` and `resetViewport`
 * take none.
 */
export const BrowserAction = Schema.Literals([
  "back",
  "forward",
  "reload",
  "stop",
  "open",
  "tab",
  "newTab",
  "closeTab",
  "resetViewport",
]);
export type BrowserAction = typeof BrowserAction.Type;

export class ClotsRpcs extends RpcGroup.make(
  Rpc.make("WatchBots", { success: Schema.Array(BotSummary), stream: true }),
  /** Creates a bot in a project, or in no project when `projectId` is left out or `null`. Its skills become a plugin that only it loads. */
  Rpc.make("CreateBot", {
    payload: {
      name: Schema.String,
      instructions: Schema.String,
      color: BotColor,
      shape: BotShape,
      projectId: Schema.optional(Schema.NullOr(Schema.String)),
      skills: Schema.optional(Schema.Array(BotSkill)),
    },
    success: Bot,
  }),
  /**
   * Changes the given fields of a bot and leaves the others. A running session gets a new name or
   * new instructions with the next message, after it finishes its current work.
   */
  Rpc.make("UpdateBot", {
    payload: {
      botId: BotId,
      name: Schema.optional(Schema.String),
      instructions: Schema.optional(Schema.String),
      color: Schema.optional(BotColor),
      shape: Schema.optional(BotShape),
    },
    error: Schema.Union([BotNotFound, CloneIsReadOnly]),
  }),

  /** Closes the bot's browser. Its logins stay in the profile, and the bot opens the browser again when it needs it. */
  Rpc.make("StopBrowser", { payload: { botId: BotId }, error: BotNotFound }),

  /** Navigates the bot's browser, as the buttons and the address bar of a browser do. */
  Rpc.make("NavigateBrowser", {
    payload: { botId: BotId, action: BrowserAction, target: Schema.optional(Schema.String) },
    error: BotNotFound,
  }),

  /** Lists the other bots of the bot's project that are logged in on the site of a page, latest first. */
  Rpc.make("FindLogins", {
    payload: { botId: BotId, url: Schema.String },
    success: Schema.Array(LoginSource),
    error: BotNotFound,
  }),

  /** Copies the login of another bot on the site of a page into the bot's browser, and reloads that page. */
  Rpc.make("CopyLogin", {
    payload: { botId: BotId, fromBotId: BotId, url: Schema.String },
    error: Schema.Union([BotNotFound, LoginCopyFailed]),
  }),

  /** Puts the bots of one sidebar group in the given order. */
  Rpc.make("ReorderBots", { payload: { botIds: Schema.Array(BotId) } }),

  Rpc.make("SetBotUnread", {
    payload: { botId: BotId, unread: Schema.Boolean },
    error: BotNotFound,
  }),

  /** Pins a bot to the top of the sidebar, or unpins it. A pinned bot goes after the other pinned bots. */
  Rpc.make("SetBotPinned", {
    payload: { botId: BotId, pinned: Schema.Boolean },
    error: BotNotFound,
  }),

  /** Mutes a bot and its clones, or unmutes them. A clone cannot be muted on its own. */
  Rpc.make("SetBotMuted", {
    payload: { botId: BotId, muted: Schema.Boolean },
    error: Schema.Union([BotNotFound, CloneIsReadOnly]),
  }),

  /** Creates a bot with the settings of another bot. The copy starts with an empty thread and no notes. */
  Rpc.make("DuplicateBot", {
    payload: { botId: BotId },
    success: Bot,
    error: BotNotFound,
  }),

  /** Stops the bot and deletes it with its thread, routines and notes directory. */
  Rpc.make("DeleteBot", {
    payload: { botId: BotId },
    error: BotNotFound,
  }),

  /** Changes the model of a bot. A running session switches at once. */
  Rpc.make("SetBotModel", {
    payload: { botId: BotId, model: BotModel },
    error: Schema.Union([BotNotFound, CloneIsReadOnly]),
  }),

  Rpc.make("WatchProjects", { success: ProjectList, stream: true }),
  Rpc.make("CreateProject", {
    payload: { name: Schema.String, directory: Schema.NullOr(Schema.String) },
    success: Project,
    error: ProjectDirectoryNotFound,
  }),

  Rpc.make("RenameProject", { payload: { projectId: Schema.String, name: Schema.String } }),

  /**
   * Changes the directory of a project, or clears it with null. The project's bots and their clones
   * then start new sessions in the new directory. An unknown project changes nothing.
   */
  Rpc.make("SetProjectDirectory", {
    payload: { projectId: Schema.String, directory: Schema.NullOr(Schema.String) },
    error: ProjectDirectoryNotFound,
  }),

  /** Puts the projects in the given order, with Personal after the first `personalIndex` of them. */
  Rpc.make("ReorderProjects", {
    payload: { projectIds: Schema.Array(Schema.String), personalIndex: Schema.Number },
  }),

  /** Deletes a project. Its bots move to no project and keep their threads. The directory on the host stays. */
  Rpc.make("DeleteProject", { payload: { projectId: Schema.String } }),

  /** Moves a bot and its clones to a project, or to no project. They then start new sessions in the new directory. */
  Rpc.make("SetBotProject", {
    payload: { botId: BotId, projectId: Schema.NullOr(Schema.String) },
    error: Schema.Union([BotNotFound, CloneIsReadOnly]),
  }),

  /**
   * Replays the stored messages after `afterSequence`, then sends live events. A client without
   * messages sends 0 and gets only the last page of the thread.
   */
  Rpc.make("SubscribeThread", {
    payload: { botId: BotId, afterSequence: Schema.Number },
    success: ThreadEvent,
    error: BotNotFound,
    stream: true,
  }),
  /**
   * Reads up to `limit` messages right before `beforeSequence` or right after `afterSequence`, oldest
   * first. A thread pages back through its history with it, and opens around an old search result.
   */
  Rpc.make("GetMessages", {
    payload: {
      botId: BotId,
      beforeSequence: Schema.optional(Schema.Number),
      afterSequence: Schema.optional(Schema.Number),
      limit: Schema.Number,
    },
    success: Schema.Array(Message),
    error: BotNotFound,
  }),
  /**
   * Counts the operator as a viewer of the bot's conversation while the stream is open. A bot turns
   * unread only while nobody views it. A `focused` view also keeps the phones quiet about the bot.
   */
  Rpc.make("ViewBot", {
    payload: { botId: BotId, focused: Schema.optional(Schema.Boolean) },
    error: BotNotFound,
    stream: true,
  }),
  /** Stores the operator's message under `messageId`, which the client makes, so it can match the stored copy to the one it shows while sending. */
  Rpc.make("SendMessage", {
    payload: {
      botId: BotId,
      messageId: Schema.String.check(Schema.isUUID()),
      text: Schema.String,
      attachments: Schema.Array(Upload),
      /** Ids of attachments already uploaded via `POST /attachments/<botId>` for this bot. */
      attachmentIds: Schema.optional(Schema.Array(Schema.String.check(Schema.isUUID()))),
      /** The message of this thread that the operator replies to. The bot gets its full text as a quote. */
      replyToId: Schema.optional(Schema.String),
    },
    error: BotNotFound,
  }),
  /**
   * Gives a bot a message from a bot on another clots server of the operator, as `send_bot_message`
   * does on one server. `from.server` names the sender's server, so the bot knows where to answer.
   * A Personal bot reaches the bots of all projects, and a project bot those of the project with the same name.
   */
  Rpc.make("DeliverBotMessage", {
    payload: {
      botId: BotId,
      from: Schema.Struct({
        id: BotId,
        name: Schema.String,
        server: Schema.String,
        /** The name of the sender's project, or null for Personal. The receiver refuses a project bot of another project. */
        project: Schema.NullOr(Schema.String),
      }),
      text: Schema.String,
    },
    error: BotNotFound,
  }),
  Rpc.make("InterruptBot", { payload: { botId: BotId }, error: BotNotFound }),
  /** Kills the Claude process and its child processes when Stop could not end them. */
  Rpc.make("ForceStopBot", { payload: { botId: BotId }, error: BotNotFound }),
  /** Stops one background task of a bot. The live state drops it when the session reports the change. */
  Rpc.make("StopTask", { payload: { botId: BotId, taskId: Schema.String }, error: BotNotFound }),
  Rpc.make("ResolveApproval", {
    payload: { botId: BotId, approvalId: Schema.String, decision: ApprovalDecision },
    error: BotNotFound,
  }),
  Rpc.make("ResolveHandoff", {
    payload: { botId: BotId, handoffId: Schema.String },
    error: BotNotFound,
  }),
  Rpc.make("ResolveLoginRequest", {
    payload: { botId: BotId, requestId: Schema.String, decision: LoginDecision },
    error: BotNotFound,
  }),
  /** Fills in the login that the bot asked for, or declines it with `null`. The live state tells how the fill went. */
  Rpc.make("ResolveCredentialRequest", {
    payload: {
      botId: BotId,
      requestId: Schema.String,
      values: Schema.NullOr(CredentialValues),
    },
    error: BotNotFound,
  }),

  /** The skills that the bot can start with `/name`, as its last session reported them. */
  Rpc.make("WatchSkills", {
    payload: { botId: BotId },
    success: Schema.Array(Skill),
    stream: true,
  }),
  /** The bot's own skills, with their text. The list follows the skill files, also when the bot changes them. */
  Rpc.make("WatchBotSkills", {
    payload: { botId: BotId },
    success: Schema.Array(BotSkill),
    error: BotNotFound,
    stream: true,
  }),
  /** Adds or changes one of the bot's own skills. With `previousName`, the skill had that name before. */
  Rpc.make("SaveBotSkill", {
    payload: { botId: BotId, skill: BotSkill, previousName: Schema.optional(Schema.String) },
    error: Schema.Union([BotNotFound, InvalidSkill, CloneIsReadOnly]),
  }),
  Rpc.make("DeleteBotSkill", {
    payload: { botId: BotId, name: Schema.String },
    error: Schema.Union([BotNotFound, InvalidSkill, CloneIsReadOnly]),
  }),
  Rpc.make("WatchSchedules", {
    payload: { botId: BotId },
    success: Schema.Array(Schedule),
    stream: true,
  }),
  Rpc.make("CreateSchedule", {
    payload: { botId: BotId, cron: Schema.String, prompt: Schema.String, place: RoutinePlace },
    success: Schedule,
    error: Schema.Union([BotNotFound, InvalidCron, TooManyClones, CloneIsReadOnly]),
  }),
  /** Changes the schedule, the prompt and the place of a routine. The next run follows from the new schedule. */
  Rpc.make("UpdateSchedule", {
    payload: { id: Schema.String, cron: Schema.String, prompt: Schema.String, place: RoutinePlace },
    error: Schema.Union([InvalidCron, TooManyClones]),
  }),
  Rpc.make("SetSchedulePaused", { payload: { id: Schema.String, paused: Schema.Boolean } }),
  Rpc.make("DeleteSchedule", { payload: { id: Schema.String } }),
  Rpc.make("GetUpdateInfo", { success: UpdateInfo }),
  Rpc.make("GetAccount", { success: Account }),
  /** Adds one client report to the diagnostics log of the server. */
  Rpc.make("ReportDiagnostics", { payload: { report: ClientDiagnostics } }),
  /** Follows how other devices reach the server over Tailscale. It sends a new state each time it changes. */
  Rpc.make("WatchRemoteAccess", { success: RemoteAccess, stream: true }),
  /** Puts the server on the tailnet or takes it off, and keeps the choice for the next start. Returns the new state. */
  Rpc.make("SetRemoteAccess", { payload: { enabled: Schema.Boolean }, success: RemoteAccess }),
  /** Finds the messages of every thread that hold all words of the query, as words or word starts, best match first. */
  Rpc.make("SearchMessages", {
    payload: { query: Schema.String, limit: Schema.Number },
    success: Schema.Array(MessageHit),
  }),
  /** Adds a phone, by its Expo push token, to the devices that get a notification when a bot finishes. */
  Rpc.make("RegisterPushDevice", { payload: { token: Schema.String } }),
  /** Takes a phone out of the devices that get a notification, when the operator turns notifications off on it. */
  Rpc.make("UnregisterPushDevice", { payload: { token: Schema.String } }),
  /** The server's name, its tailnet address and its links to other servers. */
  Rpc.make("WatchServer", { success: ServerInfo, stream: true }),
  /**
   * Links this server with the server at `url`, so their bots reach each other. With `linkBack`, the
   * default, this server first asks the other server to link back, and links nothing when that fails.
   */
  Rpc.make("LinkServer", {
    payload: { url: Schema.String, linkBack: Schema.optional(Schema.Boolean) },
    error: LinkFailed,
  }),
  /**
   * Unlinks this server from the server at `url`. With `unlinkBack`, the default, the other server unlinks
   * too. `bothSides` is false when the other server did not answer, so it still lists this server.
   */
  Rpc.make("UnlinkServer", {
    payload: { url: Schema.String, unlinkBack: Schema.optional(Schema.Boolean) },
    success: Schema.Struct({ bothSides: Schema.Boolean }),
  }),
  /** Installs the latest release and restarts the server. The connection drops, and the client connects again. */
  Rpc.make("UpdateServer", { error: UpdateFailed }),
  /** Reads a pull request from GitHub with the server's gh login: its files, review threads and conversation. */
  Rpc.make("GetPullRequest", {
    payload: { ref: PullRequestRef },
    success: PullRequest,
    error: GitHubError,
  }),
  /**
   * Reads only the metadata and file stats of a pull request for inline cards and links, without
   * fetching unified diff patches, review threads, conversation comments or reviewers.
   */
  Rpc.make("GetPullRequestSummary", {
    payload: { ref: PullRequestRef },
    success: PullRequestSummary,
    error: GitHubError,
  }),
  /** Posts a reply in a review thread at once, without a pending review. */
  Rpc.make("ReplyToPullRequestThread", {
    payload: { ref: PullRequestRef, threadId: Schema.String, body: Schema.String },
    success: PullRequest,
    error: GitHubError,
  }),
  Rpc.make("ResolvePullRequestThread", {
    payload: { ref: PullRequestRef, threadId: Schema.String },
    success: PullRequest,
    error: GitHubError,
  }),
  /** Posts a comment on the pull request itself. */
  Rpc.make("CommentOnPullRequest", {
    payload: { ref: PullRequestRef, body: Schema.String },
    success: PullRequest,
    error: GitHubError,
  }),
  /** Approves the pull request or requests changes. A request for changes needs a body. */
  Rpc.make("ReviewPullRequest", {
    payload: {
      ref: PullRequestRef,
      event: Schema.Literals(["approve", "request_changes"]),
      body: Schema.String,
    },
    success: PullRequest,
    error: GitHubError,
  }),
  /**
   * Sends a review with comments on lines of the diff. It is a call of its own, so a server without
   * it fails the review and does not send it without the comments.
   */
  Rpc.make("SubmitPullRequestReview", {
    payload: {
      ref: PullRequestRef,
      event: Schema.Literals(["approve", "request_changes", "comment"]),
      body: Schema.String,
      comments: Schema.Array(PullRequestReviewComment),
    },
    success: PullRequest,
    error: GitHubError,
  }),
  /** Lists the people who can be asked to review the pull request, without its author. */
  Rpc.make("ListPullRequestReviewerCandidates", {
    payload: { ref: PullRequestRef },
    success: Schema.Array(GitHubPerson),
    error: GitHubError,
  }),
  /** Asks a person to review the pull request. */
  Rpc.make("RequestPullRequestReviewer", {
    payload: { ref: PullRequestRef, login: Schema.String },
    success: PullRequest,
    error: GitHubError,
  }),
  /** Marks a file of the pull request as viewed on GitHub, or not viewed. */
  Rpc.make("SetPullRequestFileViewed", {
    payload: { ref: PullRequestRef, path: Schema.String, viewed: Schema.Boolean },
    success: PullRequest,
    error: GitHubError,
  }),
  /**
   * Marks a file of the pull request as viewed or not viewed on GitHub without re-fetching and
   * returning the full pull request and its diff patches.
   */
  Rpc.make("MarkPullRequestFileViewed", {
    payload: { ref: PullRequestRef, path: Schema.String, viewed: Schema.Boolean },
    success: Schema.Struct({ path: Schema.String, viewed: Schema.Boolean }),
    error: GitHubError,
  }),
) {}
