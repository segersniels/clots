import type {
  Attachment,
  Bot,
  BotId,
  BotModel,
  Message,
  MessageHit,
  MessageRole,
  ReplyTarget,
  Skill,
  TraceStep,
} from "@clots/contracts";

/** The fields that the operator chooses for a new bot. */
type NewBot = Pick<Bot, "name" | "instructions" | "color" | "shape">;

/** The fields of a bot that an update can change. A field that is absent keeps its value. */
export type BotChanges = { readonly [Field in keyof NewBot]?: NewBot[Field] | undefined };
import { Context, Effect, Layer } from "effect";
import { SqlClient, type Statement } from "effect/sql";
import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";

import { ClotsConfig, DEFAULT_PORT } from "../config.ts";
import type { UnfinishedWork } from "./UnfinishedWork.ts";

/** The model of a new bot. The operator changes it per bot. */
const DEFAULT_MODEL: BotModel = "opus";

/** The messages of one page of a thread. A client loads a thread page by page, from its end. */
const THREAD_PAGE_SIZE = 50;

/** Maximum characters sent for each search hit. Clients display a single truncated matching line. */
const SEARCH_SNIPPET_LENGTH = 280;

/** Characters kept before the match when slicing a long line, staying above the client's 36-char lead window. */
const SEARCH_SNIPPET_LEAD = 80;

/**
 * Extracts a compact snippet around the search match while preserving the matching line so
 * client-side `matchLine()` highlighting behaves identically without shipping multi-KB messages.
 */
export const searchSnippet = (text: string, query: string): string => {
  if (text.length <= SEARCH_SNIPPET_LENGTH) {
    return text;
  }

  const term = query.trim().toLowerCase();
  const words = term.match(/[\p{L}\p{N}]+/gu) ?? [];
  const lines = text.split("\n");

  /** Finds the first line whose lowercase form passes the check. */
  const findLine = (matches: (lower: string) => boolean) =>
    lines.find((candidate) => matches(candidate.toLowerCase()));

  // The client highlights this term when the snippet does not hold the whole query.
  const firstTerm = term.split(" ")[0] ?? "";

  // Prefer the line with the whole query, then one with every word, then one with the first term, then one with any word.
  let line = term === "" ? undefined : findLine((lower) => lower.includes(term));
  if (line === undefined && words.length > 1) {
    line = findLine((lower) => words.every((word) => lower.includes(word)));
  }

  if (line === undefined && firstTerm !== "") {
    line = findLine((lower) => lower.includes(firstTerm));
  }

  line ??= findLine((lower) => words.some((word) => lower.includes(word)));
  line ??= lines.find((candidate) => candidate.trim() !== "");
  line ??= lines[0] ?? "";

  if (line.length <= SEARCH_SNIPPET_LENGTH) {
    return line;
  }

  const lower = line.toLowerCase();
  const fullIndex = term === "" ? -1 : lower.indexOf(term);

  let wordIndex = -1;
  for (const word of words) {
    const index = lower.indexOf(word);
    if (index !== -1 && (wordIndex === -1 || index < wordIndex)) {
      wordIndex = index;
    }
  }

  // Keep the term that the client highlights in view before any other word.
  const firstTermIndex = firstTerm === "" ? -1 : lower.indexOf(firstTerm);
  if (firstTermIndex !== -1) {
    wordIndex = firstTermIndex;
  }

  const matchIndex = fullIndex !== -1 ? fullIndex : Math.max(0, wordIndex);
  const start = matchIndex <= SEARCH_SNIPPET_LEAD ? 0 : matchIndex - SEARCH_SNIPPET_LEAD;
  const prefix = start > 0 ? "…" : "";
  const remaining = SEARCH_SNIPPET_LENGTH - prefix.length;
  const needsSuffix = start + remaining < line.length;
  const body = needsSuffix ? line.slice(start, start + remaining - 1).trimEnd() : line.slice(start);

  return `${prefix}${body}${needsSuffix ? "…" : ""}`;
};

/**
 * Finds the first port that a server gives to a bot's browser stream. The DevTools port of each bot
 * is 1000 higher. A server on another port, such as a test server, gets a range of its own below the
 * operator's, so its bots never reach the browser of one of the operator's bots.
 */
const firstBrowserStreamPort = (serverPort: number) =>
  serverPort === DEFAULT_PORT ? 48100 : 40000 + (serverPort % 100) * 10;

/** A bot with the host fields that clients do not see. */
export interface StoredBot extends Bot {
  readonly workingDirectory: string;
  readonly browserStreamPort: number;
  readonly sdkSessionId: string | null;
  /** The `claude` process of the bot's session. It stays set when a server restart cuts the session off. */
  readonly claudePid: number | null;
  /** The last transcript entry of the session that the thread has. */
  readonly syncedUuid: string | null;
  /** What the bot still had to do when the server stopped. An idle bot has none. */
  readonly unfinishedWork: UnfinishedWork | null;
  readonly projectName: string | null;
  /** The directory of the bot's project. The bot works there when it is set. */
  readonly projectDirectory: string | null;
  readonly lastMessageText: string | null;
  readonly lastMessageAt: number | null;
  readonly unread: boolean;
  readonly pinned: boolean;
  readonly muted: boolean;
  /** The bot that made this clone. It gets the clone's reports and can delete it. */
  readonly orchestratedBy: BotId | null;
  /** The name of the bot that this clone mirrors. */
  readonly parentName: string | null;
  /** The notes directory of the bot that this clone mirrors. The clone loads its skills from there. */
  readonly parentDirectory: string | null;
}

/** A bot as SQLite returns it: the flags are integers, and the unfinished work is JSON text. */
interface BotRow extends Omit<StoredBot, "unread" | "pinned" | "muted" | "unfinishedWork"> {
  readonly unfinishedWork: string | null;
  readonly unread: number;
  readonly pinned: number;
  readonly muted: number;
}

const toStoredBot = (row: BotRow): StoredBot => ({
  ...row,
  unfinishedWork:
    row.unfinishedWork === null ? null : (JSON.parse(row.unfinishedWork) as UnfinishedWork),
  unread: row.unread === 1,
  pinned: row.pinned === 1,
  muted: row.muted === 1,
});

/** A message as SQLite returns it: the attachment list is JSON text. */
interface MessageRow extends Omit<Message, "attachments" | "steps" | "replyTo"> {
  readonly attachments: string;
  readonly steps: string;
  readonly replyTo: string | null;
}

const toMessage = ({ replyTo, ...row }: MessageRow): Message => ({
  ...row,
  ...(replyTo === null ? {} : { replyTo: JSON.parse(replyTo) }),
  attachments: JSON.parse(row.attachments),
  steps: JSON.parse(row.steps),
});

/** A new bot, plus the fields that a copy or a clone brings of its own. */
type NewBotCopy = NewBot &
  Partial<
    Pick<Bot, "model" | "projectId" | "clonedFrom"> & Pick<StoredBot, "orchestratedBy" | "muted">
  >;

export class BotRepository extends Context.Service<
  BotRepository,
  {
    readonly list: Effect.Effect<ReadonlyArray<StoredBot>>;
    find(botId: BotId): Effect.Effect<StoredBot | undefined>;
    /** Creates a bot with the default model and no project, unless a copy brings its own. */
    create(bot: NewBotCopy): Effect.Effect<StoredBot>;
    /** Deletes the bot, its thread, its routines and its notes directory. */
    remove(bot: StoredBot): Effect.Effect<void>;
    setUnread(botId: BotId, unread: boolean): Effect.Effect<void>;
    /** Marks the bot as unread after a turn that nobody saw. A muted bot, or a clone of one, stays as it is. */
    markUnseenTurn(botId: BotId): Effect.Effect<void>;
    /** Pins or unpins a bot. A bot that gets pinned goes to the end of the order, after the other pinned bots. */
    setPinned(botId: BotId, pinned: boolean): Effect.Effect<void>;
    setMuted(botId: BotId, muted: boolean): Effect.Effect<void>;
    setSdkSessionId(botId: BotId, sdkSessionId: string): Effect.Effect<void>;
    setClaudePid(botId: BotId, pid: number | null): Effect.Effect<void>;
    setSyncedUuid(botId: BotId, uuid: string): Effect.Effect<void>;
    setUnfinishedWork(botId: BotId, work: UnfinishedWork | null): Effect.Effect<void>;
    /** Changes only the given fields, so that two quick edits do not undo each other. */
    update(botId: BotId, changes: BotChanges): Effect.Effect<void>;
    setModel(botId: BotId, model: BotModel): Effect.Effect<void>;
    /**
     * Moves the bot and its clones to a project. A move to another directory also forgets their sessions,
     * which belong to the old one.
     */
    setProject(botId: BotId, projectId: string | null): Effect.Effect<void>;
    /** Puts the given bots in this order. Bots that the list leaves out keep their place. */
    reorder(botIds: ReadonlyArray<BotId>): Effect.Effect<void>;
    /** Stores a message at the end of the bot's thread. Gives `undefined` when a message with the id exists already. */
    appendMessage(
      botId: BotId,
      role: MessageRole,
      text: string,
      attachments?: ReadonlyArray<Attachment>,
      steps?: ReadonlyArray<TraceStep>,
      /** The id that the client made for the message. Without one, the server makes it. */
      id?: string,
      replyTo?: ReplyTarget,
    ): Effect.Effect<Message | undefined>;
    /** Finds a message in the bot's thread. */
    findMessage(botId: BotId, messageId: string): Effect.Effect<Message | undefined>;
    /** Reads the messages after `afterSequence`, oldest first: all of them, or the first `limit`. */
    messagesAfter(
      botId: BotId,
      afterSequence: number,
      limit?: number,
    ): Effect.Effect<ReadonlyArray<Message>>;
    /** Reads the `limit` messages right before `beforeSequence`, oldest first. */
    messagesBefore(
      botId: BotId,
      beforeSequence: number,
      limit?: number,
    ): Effect.Effect<ReadonlyArray<Message>>;
    /** Finds the messages of every thread that hold each word of the query as a word or the start of one, best match first. */
    searchMessages(query: string, limit: number): Effect.Effect<ReadonlyArray<MessageHit>>;
    skills(botId: BotId): Effect.Effect<ReadonlyArray<Skill>>;
    /** Keeps the skills that the bot's session reported, so the composer can offer them while no session runs. */
    setSkills(botId: BotId, skills: ReadonlyArray<Skill>): Effect.Effect<void>;
  }
>()("clots/bots/BotRepository") {
  static readonly layer = Layer.effect(
    BotRepository,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const config = yield* ClotsConfig;

      const select = (where: Statement.Fragment) =>
        sql<BotRow>`
        SELECT
          bots.id,
          bots.name,
          -- A clone has the settings of the bot that it mirrors. Only its name is its own.
          COALESCE(parent.instructions, bots.instructions) AS instructions,
          COALESCE(parent.color, bots.color) AS color,
          COALESCE(parent.shape, bots.shape) AS shape,
          COALESCE(parent.model, bots.model) AS model,
          COALESCE(parent.muted, bots.muted) AS muted,
          bots.project_id AS projectId,
          bots.cloned_from AS clonedFrom,
          bots.orchestrated_by AS orchestratedBy,
          parent.name AS parentName,
          parent.working_directory AS parentDirectory,
          projects.name AS projectName,
          projects.directory AS projectDirectory,
          bots.created_at AS createdAt,
          bots.working_directory AS workingDirectory,
          bots.browser_stream_port AS browserStreamPort,
          threads.sdk_session_id AS sdkSessionId,
          threads.claude_pid AS claudePid,
          threads.synced_uuid AS syncedUuid,
          threads.unfinished_work AS unfinishedWork,
          threads.unread,
          bots.pinned,
          (
            SELECT text FROM messages
            -- A trace has no text, and a divider is no message, so the bot list skips them.
            WHERE thread_id = threads.id AND role NOT IN ('trace', 'compact', 'settings')
            ORDER BY sequence DESC LIMIT 1
          ) AS lastMessageText,
          (
            SELECT created_at FROM messages
            WHERE thread_id = threads.id
            ORDER BY sequence DESC LIMIT 1
          ) AS lastMessageAt
        FROM bots
        JOIN threads ON threads.bot_id = bots.id
        LEFT JOIN projects ON projects.id = bots.project_id
        LEFT JOIN bots AS parent ON parent.id = bots.cloned_from
        ${where}
        ORDER BY bots.sort_order, bots.created_at
      `.pipe(Effect.map((rows) => rows.map(toStoredBot)));

      const list = select(sql``).pipe(Effect.orDie);

      const find = (botId: BotId) =>
        select(sql`WHERE bots.id = ${botId}`).pipe(
          Effect.map((rows) => rows[0]),
          Effect.orDie,
        );

      const create = ({
        name,
        instructions,
        color,
        shape,
        model = DEFAULT_MODEL,
        projectId = null,
        clonedFrom = null,
        orchestratedBy = null,
        muted = false,
      }: NewBotCopy) =>
        Effect.gen(function* () {
          const id = crypto.randomUUID() as BotId;
          const workingDirectory = join(config.home, "bots", id);
          const createdAt = Date.now();
          mkdirSync(workingDirectory, { recursive: true });

          yield* sql`
            INSERT INTO bots (id, name, instructions, color, shape, model, project_id, cloned_from, orchestrated_by, muted, working_directory, browser_stream_port, sort_order, created_at)
            SELECT
              ${id}, ${name}, ${instructions}, ${color}, ${shape}, ${model}, ${projectId}, ${clonedFrom}, ${orchestratedBy}, ${muted ? 1 : 0}, ${workingDirectory},
              COALESCE(MAX(browser_stream_port) + 1, ${firstBrowserStreamPort(config.port)}),
              COALESCE(MAX(sort_order), 0) + 1,
              ${createdAt}
            FROM bots
          `;
          yield* sql`
            INSERT INTO threads (id, bot_id, created_at)
            VALUES (${crypto.randomUUID()}, ${id}, ${createdAt})
          `;

          return (yield* find(id))!;
        }).pipe(sql.withTransaction, Effect.orDie);

      const remove = (bot: StoredBot) =>
        Effect.gen(function* () {
          yield* sql`DELETE FROM messages WHERE thread_id IN (SELECT id FROM threads WHERE bot_id = ${bot.id})`;
          yield* sql`DELETE FROM threads WHERE bot_id = ${bot.id}`;
          yield* sql`DELETE FROM schedules WHERE bot_id = ${bot.id}`;
          yield* sql`DELETE FROM bots WHERE id = ${bot.id}`;
        }).pipe(
          sql.withTransaction,
          // The rows go first, so a failed delete never leaves a bot without its notes.
          Effect.andThen(
            Effect.sync(() => rmSync(bot.workingDirectory, { recursive: true, force: true })),
          ),
          Effect.orDie,
        );

      const setUnread = (botId: BotId, unread: boolean) =>
        sql`UPDATE threads SET unread = ${unread ? 1 : 0} WHERE bot_id = ${botId}`.pipe(
          Effect.asVoid,
          Effect.orDie,
        );

      const markUnseenTurn = (botId: BotId) =>
        sql`
          UPDATE threads SET unread = 1
          WHERE bot_id = ${botId} AND NOT (
            SELECT COALESCE(parent.muted, bots.muted) FROM bots
            LEFT JOIN bots AS parent ON parent.id = bots.cloned_from
            WHERE bots.id = ${botId}
          )
        `.pipe(Effect.asVoid, Effect.orDie);

      const setMuted = (botId: BotId, muted: boolean) =>
        sql`UPDATE bots SET muted = ${muted ? 1 : 0} WHERE id = ${botId}`.pipe(
          Effect.asVoid,
          Effect.orDie,
        );

      const setPinned = (botId: BotId, pinned: boolean) =>
        sql`
          UPDATE bots
          SET
            sort_order = CASE WHEN ${pinned ? 1 : 0} = 1 AND pinned = 0 THEN (SELECT MAX(sort_order) + 1 FROM bots) ELSE sort_order END,
            pinned = ${pinned ? 1 : 0}
          WHERE id = ${botId}
        `.pipe(Effect.asVoid, Effect.orDie);

      const setSdkSessionId = (botId: BotId, sdkSessionId: string) =>
        sql`UPDATE threads SET sdk_session_id = ${sdkSessionId} WHERE bot_id = ${botId}`.pipe(
          Effect.asVoid,
          Effect.orDie,
        );

      const setClaudePid = (botId: BotId, pid: number | null) =>
        sql`UPDATE threads SET claude_pid = ${pid} WHERE bot_id = ${botId}`.pipe(
          Effect.asVoid,
          Effect.orDie,
        );

      const setSyncedUuid = (botId: BotId, uuid: string) =>
        sql`UPDATE threads SET synced_uuid = ${uuid} WHERE bot_id = ${botId}`.pipe(
          Effect.asVoid,
          Effect.orDie,
        );

      const setUnfinishedWork = (botId: BotId, work: UnfinishedWork | null) =>
        sql`UPDATE threads SET unfinished_work = ${work === null ? null : JSON.stringify(work)} WHERE bot_id = ${botId}`.pipe(
          Effect.asVoid,
          Effect.orDie,
        );

      const update = (botId: BotId, { name, instructions, color, shape }: BotChanges) =>
        sql`
          UPDATE bots
          SET
            name = COALESCE(${name ?? null}, name),
            instructions = COALESCE(${instructions ?? null}, instructions),
            color = COALESCE(${color ?? null}, color),
            shape = COALESCE(${shape ?? null}, shape)
          WHERE id = ${botId}
        `.pipe(Effect.asVoid, Effect.orDie);

      const setModel = (botId: BotId, model: BotModel) =>
        sql`UPDATE bots SET model = ${model} WHERE id = ${botId}`.pipe(Effect.asVoid, Effect.orDie);

      const setProject = (botId: BotId, projectId: string | null) =>
        Effect.gen(function* () {
          /**
           * Claude Code stores a session under its directory, so the old session cannot resume in a new one.
           * A move between projects with the same directory, or with none, keeps the session.
           */
          yield* sql`
            UPDATE threads SET sdk_session_id = NULL
            WHERE bot_id IN (SELECT id FROM bots WHERE id = ${botId} OR cloned_from = ${botId})
              AND COALESCE((SELECT directory FROM projects WHERE id = ${projectId}), '') != COALESCE(
                (SELECT projects.directory FROM bots JOIN projects ON projects.id = bots.project_id WHERE bots.id = threads.bot_id),
                ''
              )
          `;
          // A bot that joins another group goes to its end. Its clones show under it, so they go with it.
          yield* sql`
            UPDATE bots
            SET
              sort_order = CASE WHEN project_id IS ${projectId} THEN sort_order ELSE (SELECT MAX(sort_order) + 1 FROM bots) END,
              project_id = ${projectId}
            WHERE id = ${botId} OR cloned_from = ${botId}
          `;
        }).pipe(sql.withTransaction, Effect.orDie);

      const reorder = (botIds: ReadonlyArray<BotId>) =>
        Effect.gen(function* () {
          // The bots swap their places among themselves, so their order against other bots stays.
          const rows = yield* sql<{ sortOrder: number }>`
            SELECT sort_order AS sortOrder FROM bots WHERE id IN ${sql.in(botIds)} ORDER BY sort_order
          `;
          const places = rows.map((row) => row.sortOrder);

          for (const [index, botId] of botIds.entries()) {
            yield* sql`UPDATE bots SET sort_order = ${places[index] ?? index} WHERE id = ${botId}`;
          }
        }).pipe(sql.withTransaction, Effect.orDie);

      const appendMessage = (
        botId: BotId,
        role: MessageRole,
        text: string,
        attachments: ReadonlyArray<Attachment> = [],
        steps: ReadonlyArray<TraceStep> = [],
        id: string = crypto.randomUUID(),
        replyTo?: ReplyTarget,
      ) =>
        sql<MessageRow>`
          INSERT INTO messages (id, thread_id, sequence, role, text, attachments, steps, reply_to, created_at)
          SELECT
            ${id}, threads.id,
            COALESCE((SELECT MAX(sequence) FROM messages WHERE thread_id = threads.id), 0) + 1,
            ${role}, ${text}, ${JSON.stringify(attachments)}, ${JSON.stringify(steps)}, ${replyTo === undefined ? null : JSON.stringify(replyTo)}, ${Date.now()}
          FROM threads
          WHERE threads.bot_id = ${botId}
          ON CONFLICT (id) DO NOTHING
          RETURNING id, ${botId} AS botId, sequence, role, text, attachments, steps, reply_to AS replyTo, created_at AS createdAt
        `.pipe(
          // A resend of a message that the server already has inserts no row.
          Effect.map((rows) => (rows[0] === undefined ? undefined : toMessage(rows[0]))),
          Effect.orDie,
        );

      /** The columns of a message row. The queries that read messages share them, so they cannot drift apart. */
      const messageColumns = (botId: BotId) => sql`
        messages.id, ${botId} AS botId, messages.sequence, messages.role, messages.text,
        messages.attachments, messages.steps, messages.reply_to AS replyTo, messages.created_at AS createdAt
      `;

      const findMessage = (botId: BotId, messageId: string) =>
        sql<MessageRow>`
          SELECT ${messageColumns(botId)}
          FROM messages
          JOIN threads ON threads.id = messages.thread_id
          WHERE threads.bot_id = ${botId} AND messages.id = ${messageId}
        `.pipe(
          Effect.map((rows) => (rows[0] === undefined ? undefined : toMessage(rows[0]))),
          Effect.orDie,
        );

      const messagesAfter = (botId: BotId, afterSequence: number, limit?: number) =>
        sql<MessageRow>`
          SELECT ${messageColumns(botId)}
          FROM messages
          JOIN threads ON threads.id = messages.thread_id
          WHERE threads.bot_id = ${botId} AND messages.sequence > ${afterSequence}
          ORDER BY messages.sequence
          ${limit === undefined ? sql`` : sql`LIMIT ${limit}`}
        `.pipe(
          Effect.map((rows) => rows.map(toMessage)),
          Effect.orDie,
        );

      const messagesBefore = (botId: BotId, beforeSequence: number, limit = THREAD_PAGE_SIZE) =>
        sql<MessageRow>`
          SELECT ${messageColumns(botId)}
          FROM messages
          JOIN threads ON threads.id = messages.thread_id
          WHERE threads.bot_id = ${botId} AND messages.sequence < ${beforeSequence}
          ORDER BY messages.sequence DESC
          LIMIT ${limit}
        `.pipe(
          Effect.map((newestFirst) => newestFirst.toReversed().map(toMessage)),
          Effect.orDie,
        );

      const searchMessages = (query: string, limit: number) => {
        // Each word is a quoted prefix, so the operator's quotes and operators are plain text. Punctuation alone finds nothing.
        const match = query
          .split(/\s+/)
          .filter((word) => /[\p{L}\p{N}]/u.test(word))
          .map((word) => `"${word.replaceAll('"', '""')}"*`)
          .join(" ");

        if (match === "") {
          return Effect.succeed([]);
        }

        return sql<MessageHit>`
          SELECT threads.bot_id AS botId, messages.id AS messageId, messages.sequence, messages.text, messages.created_at AS createdAt
          FROM message_search
          JOIN messages ON messages.rowid = message_search.rowid
          JOIN threads ON threads.id = messages.thread_id
          WHERE message_search MATCH ${match}
          ORDER BY rank
          LIMIT ${limit}
        `.pipe(
          Effect.map((hits) =>
            hits.map((hit) => ({ ...hit, text: searchSnippet(hit.text, query) })),
          ),
          Effect.orDie,
        );
      };

      const skills = (botId: BotId) =>
        sql<{ readonly skills: string }>`SELECT skills FROM threads WHERE bot_id = ${botId}`.pipe(
          Effect.map((rows): ReadonlyArray<Skill> =>
            rows[0] === undefined ? [] : JSON.parse(rows[0].skills),
          ),
          Effect.orDie,
        );

      const setSkills = (botId: BotId, list: ReadonlyArray<Skill>) =>
        sql`UPDATE threads SET skills = ${JSON.stringify(list)} WHERE bot_id = ${botId}`.pipe(
          Effect.asVoid,
          Effect.orDie,
        );

      return BotRepository.of({
        list,
        find,
        create,
        remove,
        setUnread,
        setPinned,
        markUnseenTurn,
        setMuted,
        update,
        setSdkSessionId,
        setClaudePid,
        setSyncedUuid,
        setUnfinishedWork,
        setModel,
        setProject,
        reorder,
        appendMessage,
        findMessage,
        messagesAfter,
        messagesBefore,
        searchMessages,
        skills,
        setSkills,
      });
    }),
  );
}
