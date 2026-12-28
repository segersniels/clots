import { CHARACTER_COLORS, CHARACTER_SHAPES } from "@clots/character/traits";
import { Effect, Option, Schema } from "effect";

export const BotId = Schema.String.pipe(Schema.brand("BotId"));
export type BotId = typeof BotId.Type;

/** States what a bot does now. `waiting` means that it needs the operator (an approval or a handoff). */
export const BotStatus = Schema.Literals(["idle", "working", "waiting"]);
export type BotStatus = typeof BotStatus.Type;

/** The colors that a bot character can have. */
export const BotColor = Schema.Literals(CHARACTER_COLORS);
export type BotColor = typeof BotColor.Type;

/**
 * The color of a bot that a server sends. A newer server can have a color that this client does not
 * know. That bot shows as gray, because a failed decode would leave out the whole bot list.
 */
const ReceivedBotColor = BotColor.pipe(
  Schema.catchDecoding(() => Effect.succeed(Option.some("gray" as const))),
);

/** The shapes that a bot character can have. */
export const BotShape = Schema.Literals(CHARACTER_SHAPES);
export type BotShape = typeof BotShape.Type;

/**
 * The model classes that a bot can use. Each one is a Claude Code alias, so Claude Code picks the
 * newest model of that class that the account can use.
 */
export const BotModel = Schema.Literals(["haiku", "sonnet", "opus", "fable"]);
export type BotModel = typeof BotModel.Type;

/**
 * A group of bots. A project can point at a directory on the host, for example a repository.
 * A bot of that project then works in that directory.
 */
export const Project = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  directory: Schema.NullOr(Schema.String),
});
export type Project = typeof Project.Type;

/**
 * The projects in the order of the sidebar. Personal, the group of the bots without a project, sits
 * between them: `personalIndex` is the number of projects above it.
 */
export const ProjectList = Schema.Struct({
  projects: Schema.Array(Project),
  personalIndex: Schema.Number,
});
export type ProjectList = typeof ProjectList.Type;

export const Bot = Schema.Struct({
  id: BotId,
  name: Schema.String,
  instructions: Schema.String,
  color: ReceivedBotColor,
  shape: BotShape,
  model: BotModel,
  projectId: Schema.NullOr(Schema.String),
  /**
   * The bot that this clone mirrors, or `null` for a bot that is no clone. A clone has the instructions,
   * skills, look and model of that bot and shows under it. Only its name can change.
   */
  clonedFrom: Schema.NullOr(BotId),
  createdAt: Schema.Number,
});
export type Bot = typeof Bot.Type;

/** A bot plus the live fields that the bot list shows. */
export const BotSummary = Schema.Struct({
  ...Bot.fields,
  status: BotStatus,
  statusLine: Schema.String,
  lastMessageAt: Schema.NullOr(Schema.Number),
  /** The operator marked the bot as unread. The mark goes away when the operator opens the bot. */
  unread: Schema.Boolean,
  /** The operator pinned the bot to the top of the sidebar. It keeps its project. */
  pinned: Schema.Boolean,
  /**
   * The operator muted the bot: a turn that ends gives no notification and no unread mark. It still
   * calls the operator when it waits for them. A clone follows its bot. An older server leaves it out,
   * and cannot mute.
   */
  muted: Schema.optional(Schema.Boolean),
  /** When the bot's last turn ended, in Unix milliseconds. Its work in the background can run on after that. A server restart forgets it. */
  turnEndedAt: Schema.optional(Schema.Number),
});
export type BotSummary = typeof BotSummary.Type;

/** `routine` marks a prompt that a schedule sent, not the operator. */
/**
 * A `trace` message keeps the tool calls that the bot made between two of its messages. A `bot`
 * message comes from another bot through the `send_bot_message` tool. A `compact` message notes that
 * Claude Code compacted the conversation. A `settings` message notes that the operator changed the
 * name or the instructions of the bot.
 */
export const MessageRole = Schema.Literals([
  "user",
  "assistant",
  "routine",
  "trace",
  "bot",
  "compact",
  "settings",
]);
export type MessageRole = typeof MessageRole.Type;

/** A file that the operator sent with a message. The server keeps the bytes. */
export const Attachment = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  mediaType: Schema.String,
  size: Schema.Number,
});
export type Attachment = typeof Attachment.Type;

/** The largest file that a message can carry. The composer leaves out a larger one, and the server rejects it. */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

/** Counts the bytes that a base64 text holds: 3 for every 4 characters, less one for each `=` of padding. */
const base64Bytes = (data: string) =>
  Math.floor((data.length * 3) / 4) - (data.length - data.replace(/=+$/, "").length);

/** A file on its way to the server, with its bytes as base64. */
export const Upload = Schema.Struct({
  name: Schema.String,
  mediaType: Schema.String,
  // The check runs when the server decodes a request, so a larger file never reaches the server's code.
  data: Schema.String.check(
    Schema.makeFilter((data: string) => base64Bytes(data) <= MAX_UPLOAD_BYTES),
  ),
});
export type Upload = typeof Upload.Type;

/** The kind of action that a step does, which the thread shows as its icon. */
export const TraceStepKind = Schema.Literals([
  "command",
  "read",
  "edit",
  "search",
  "web",
  "browser",
  "message",
  "tool",
]);
export type TraceStepKind = typeof TraceStepKind.Type;

/** One tool call of the running turn, as the thread shows it. */
export const TraceStep = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  status: Schema.Literals(["running", "done"]),
  /** The steps of older traces have no kind. */
  kind: Schema.optional(TraceStepKind),
});
export type TraceStep = typeof TraceStep.Type;

/** The message that a reply answers. Its text comes along, because a client may not have loaded the message. */
export const ReplyTarget = Schema.Struct({
  id: Schema.String,
  /** The start of the message as Markdown, or the name of its first file when it has no text. */
  text: Schema.String,
});
export type ReplyTarget = typeof ReplyTarget.Type;

export const Message = Schema.Struct({
  id: Schema.String,
  botId: BotId,
  sequence: Schema.Number,
  role: MessageRole,
  text: Schema.String,
  attachments: Schema.Array(Attachment),
  /** The tool calls of a `trace` message. Other messages have none. */
  steps: Schema.Array(TraceStep),
  /** The message that the operator replied to with this one. */
  replyTo: Schema.optional(ReplyTarget),
  createdAt: Schema.Number,
});
export type Message = typeof Message.Type;

/** A tool call that waits for the operator's decision. */
export const PendingApproval = Schema.Struct({
  id: Schema.String,
  toolName: Schema.String,
  input: Schema.String,
  canAllowAlways: Schema.Boolean,
});
export type PendingApproval = typeof PendingApproval.Type;

export const ApprovalDecision = Schema.Literals(["allow", "allowAlways", "deny"]);
export type ApprovalDecision = typeof ApprovalDecision.Type;

/** A request from the bot for the operator to take over its browser. */
export const Handoff = Schema.Struct({
  id: Schema.String,
  reason: Schema.String,
});
export type Handoff = typeof Handoff.Type;

/** Another bot of the same project that is logged in on the site of a page. */
export const LoginSource = Schema.Struct({
  botId: BotId,
  name: Schema.String,
  color: ReceivedBotColor,
  shape: BotShape,
  /** The time of its latest cookie change on the site. */
  updatedAt: Schema.Number,
});
export type LoginSource = typeof LoginSource.Type;

/**
 * A request from the bot to use another bot's login on a site. The operator allows or skips it.
 * `done` stays shortly after the copy, so the card can say that it worked.
 */
export const LoginRequest = Schema.Struct({
  id: Schema.String,
  /** The host of the page, such as app.example.com. */
  host: Schema.String,
  from: LoginSource,
  state: Schema.Literals(["asking", "copying", "done", "failed"]),
  /** Why the copy failed, in the `failed` state. */
  error: Schema.NullOr(Schema.String),
});
export type LoginRequest = typeof LoginRequest.Type;

export const LoginDecision = Schema.Literals(["allow", "skip"]);
export type LoginDecision = typeof LoginDecision.Type;

/** A field of a login form that the operator can fill in from the chat. */
export const CredentialField = Schema.Literals(["username", "password", "code"]);
export type CredentialField = typeof CredentialField.Type;

/**
 * A request from the bot for the operator to type a login in the chat. The server fills it into the
 * bot's browser page. `done` and `failed` stay shortly after the fill, so the card can say how it
 * went. No state holds what the operator typed.
 */
export const CredentialRequest = Schema.Struct({
  id: Schema.String,
  /** The host that gets the login, with its port, as the browser reports it. It does not come from the bot. */
  host: Schema.String,
  /** The host of the page around the form, when the form is a frame from another host. */
  pageHost: Schema.optional(Schema.String),
  /** The fields that the form needs, in the order of the card. */
  fields: Schema.Array(CredentialField),
  state: Schema.Literals(["asking", "filling", "done", "failed"]),
  /** Why the fill failed, in the `failed` state. */
  error: Schema.optional(Schema.String),
});
export type CredentialRequest = typeof CredentialRequest.Type;

/** What the operator typed. `Redacted` keeps each value out of logs and errors. */
export const CredentialValues = Schema.Struct({
  username: Schema.optional(Schema.RedactedFromValue(Schema.String)),
  password: Schema.optional(Schema.RedactedFromValue(Schema.String)),
  code: Schema.optional(Schema.RedactedFromValue(Schema.String)),
});
export type CredentialValues = typeof CredentialValues.Type;

/** A task that runs in the background of a bot's session, such as a subagent. */
export const BackgroundTask = Schema.Struct({
  id: Schema.String,
  /** What runs the task: a subagent, or a shell command. Other kinds of task count as shell. */
  kind: Schema.Literals(["shell", "agent"]),
  description: Schema.String,
});
export type BackgroundTask = typeof BackgroundTask.Type;

/** The live thread state that the server does not store. A client replaces its copy on each one. */
export const ThreadLiveState = Schema.Struct({
  status: BotStatus,
  /** The tool calls of the running turn. The list is empty between turns. */
  steps: Schema.Array(TraceStep),
  approvals: Schema.Array(PendingApproval),
  handoff: Schema.NullOr(Handoff),
  loginRequest: Schema.NullOr(LoginRequest),
  /**
   * A server from before this field leaves it out. While the request waits, `handoff` has the same
   * id, so a client from before this field offers the takeover instead. A client that knows this
   * field shows only the password card.
   */
  credentialRequest: Schema.optional(Schema.NullOr(CredentialRequest)),
  /** The work that runs in the background. It can outlive the turn that started it. */
  tasks: Schema.Array(BackgroundTask),
  /**
   * A Stop that has not finished: `stopping` until the turn ends, or `unresponsive` when processes
   * of the session still run after Stop closed it. The operator can then force stop them. A server
   * from before this field leaves it out.
   */
  stop: Schema.optional(
    Schema.NullOr(
      Schema.Struct({
        state: Schema.Literals(["stopping", "unresponsive"]),
        /** When the operator pressed Stop, in Unix milliseconds. */
        requestedAt: Schema.Number,
      }),
    ),
  ),
});
export type ThreadLiveState = typeof ThreadLiveState.Type;

export const ThreadEvent = Schema.Union([
  Schema.TaggedStruct("Message", { message: Message }),
  Schema.TaggedStruct("Live", { state: ThreadLiveState }),
]);
export type ThreadEvent = typeof ThreadEvent.Type;

/** A skill or custom command that the operator can start in a message with `/name`. */
export const Skill = Schema.Struct({
  name: Schema.String,
  description: Schema.String,
  /** Marks a skill of the bot's own that hides one of the operator's skills with the same name. */
  replaces: Schema.optional(Schema.Boolean),
});
export type Skill = typeof Skill.Type;

/** Where a routine runs: in the bot's own conversation, or in a clone of the bot that shows under it. */
export const RoutinePlace = Schema.Literals(["here", "clone"]);
export type RoutinePlace = typeof RoutinePlace.Type;

export const Schedule = Schema.Struct({
  id: Schema.String,
  /** The bot that owns the routine. A routine never belongs to a clone. */
  botId: BotId,
  place: RoutinePlace,
  /** The clone that runs a routine with place "clone". The next run makes a new clone when it is `null` or deleted. */
  runnerId: Schema.NullOr(BotId),
  cron: Schema.String,
  prompt: Schema.String,
  paused: Schema.Boolean,
  nextRunAt: Schema.Number,
});
export type Schedule = typeof Schedule.Type;

/** What one client measured in its last report period, so a slow app shows in a log and not only on the operator's screen. */
export const ClientDiagnostics = Schema.Struct({
  /** A random name of one page load, so the reports of two clients stay apart. */
  client: Schema.String,
  /** The desktop app, a browser, and their platform. */
  userAgent: Schema.String,
  /** A hidden window draws no frames. */
  hidden: Schema.Boolean,
  /** The open server streams per kind. More thread streams than working and open bots is a leak. */
  openStreams: Schema.Record(Schema.String, Schema.Number),
  /** The stream values that arrived in the period, per kind. */
  streamValues: Schema.Record(Schema.String, Schema.Number),
  /** The main-thread tasks in the period that took longer than 50 ms, and their total time. */
  longTasks: Schema.Number,
  longTaskMs: Schema.Number,
  /** The frames in one second at the end of the period. It is `null` for a hidden window. */
  framesPerSecond: Schema.NullOr(Schema.Number),
});
export type ClientDiagnostics = typeof ClientDiagnostics.Type;
