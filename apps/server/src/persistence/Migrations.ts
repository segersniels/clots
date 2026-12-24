import { SqliteMigrator } from "@effect/sql-sqlite-bun";
import { Effect } from "effect";
import { SqlClient } from "effect/sql";

const initial = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  yield* sql`
    CREATE TABLE bots (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      instructions TEXT NOT NULL,
      color TEXT NOT NULL,
      shape TEXT NOT NULL,
      model TEXT NOT NULL,
      working_directory TEXT NOT NULL,
      browser_stream_port INTEGER NOT NULL UNIQUE,
      created_at INTEGER NOT NULL
    )
  `;

  yield* sql`
    CREATE TABLE threads (
      id TEXT PRIMARY KEY,
      bot_id TEXT NOT NULL UNIQUE REFERENCES bots (id),
      sdk_session_id TEXT,
      created_at INTEGER NOT NULL
    )
  `;

  yield* sql`
    CREATE TABLE messages (
      id TEXT PRIMARY KEY,
      thread_id TEXT NOT NULL REFERENCES threads (id),
      sequence INTEGER NOT NULL,
      role TEXT NOT NULL,
      text TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      UNIQUE (thread_id, sequence)
    )
  `;

  yield* sql`
    CREATE TABLE schedules (
      id TEXT PRIMARY KEY,
      bot_id TEXT NOT NULL REFERENCES bots (id),
      cron TEXT NOT NULL,
      prompt TEXT NOT NULL,
      paused INTEGER NOT NULL DEFAULT 0,
      next_run_at INTEGER NOT NULL
    )
  `;
});

const projects = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  yield* sql`
    CREATE TABLE projects (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      directory TEXT,
      created_at INTEGER NOT NULL
    )
  `;

  yield* sql`ALTER TABLE bots ADD COLUMN project_id TEXT REFERENCES projects (id)`;
});

const attachments = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  // A JSON list of the files that came with the message. The bytes are in the bot's notes directory.
  yield* sql`ALTER TABLE messages ADD COLUMN attachments TEXT NOT NULL DEFAULT '[]'`;
});

const traces = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  // A JSON list of the tool calls of a trace message.
  yield* sql`ALTER TABLE messages ADD COLUMN steps TEXT NOT NULL DEFAULT '[]'`;
});

const characters = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  // The flat outlines became clot shapes. Each bot gets the clot that is closest to its old outline.
  yield* sql`
    UPDATE bots SET shape = CASE shape
      WHEN 'circle' THEN 'drop'
      WHEN 'oval' THEN 'bean'
      WHEN 'square' THEN 'tumble'
      WHEN 'pill' THEN 'twin'
      WHEN 'triangle' THEN 'trio'
      WHEN 'hexagon' THEN 'bud'
      WHEN 'cloud' THEN 'puddle'
      WHEN 'drop' THEN 'lump'
      ELSE shape
    END
  `;
});

const unread = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  // The operator can mark a thread as unread to come back to it later.
  yield* sql`ALTER TABLE threads ADD COLUMN unread INTEGER NOT NULL DEFAULT 0`;
});

const skills = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  // A JSON list of the skills that the bot's last session reported, so the composer can offer them while no session runs.
  yield* sql`ALTER TABLE threads ADD COLUMN skills TEXT NOT NULL DEFAULT '[]'`;
});

const clones = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  // The bot that cloned this bot. No foreign key: deleting an orchestrator must not fail because of its clones.
  yield* sql`ALTER TABLE bots ADD COLUMN cloned_from TEXT`;
});

const sortOrder = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  // The operator orders the bots of a group by hand. Existing bots keep the order of their creation.
  yield* sql`ALTER TABLE bots ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0`;
  yield* sql`UPDATE bots SET sort_order = (SELECT COUNT(*) FROM bots AS earlier WHERE earlier.created_at <= bots.created_at)`;
});

const resume = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  // A session that outlives a server restart keeps working. The server follows it from its transcript after the last message it handled.
  yield* sql`ALTER TABLE threads ADD COLUMN claude_pid INTEGER`;
  yield* sql`ALTER TABLE threads ADD COLUMN synced_uuid TEXT`;
});

const search = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  /**
   * The search finds the words of a conversation: the operator's, the bots' and the routines'. Tool
   * steps and dividers stay out. A row shares its rowid with its message, which keeps a delete fast.
   * A VACUUM could number the messages again, so clots must not run one.
   */
  yield* sql`CREATE VIRTUAL TABLE message_search USING fts5(text)`;
  yield* sql`
    CREATE TRIGGER message_search_insert AFTER INSERT ON messages
    WHEN new.role IN ('user', 'assistant', 'bot', 'routine')
    BEGIN
      INSERT INTO message_search (rowid, text) VALUES (new.rowid, new.text);
    END
  `;
  yield* sql`
    CREATE TRIGGER message_search_delete AFTER DELETE ON messages
    BEGIN
      DELETE FROM message_search WHERE rowid = old.rowid;
    END
  `;
  yield* sql`
    INSERT INTO message_search (rowid, text)
    SELECT rowid, text FROM messages WHERE role IN ('user', 'assistant', 'bot', 'routine')
  `;
});

const mirrors = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  // A clone mirrors the bot in cloned_from. The bot that made it, which can be another bot, gets its reports and may delete it.
  yield* sql`ALTER TABLE bots ADD COLUMN orchestrated_by TEXT`;
  yield* sql`UPDATE bots SET orchestrated_by = cloned_from`;

  // The parent owns every routine. A routine with place 'clone' runs in the clone in runner_id.
  yield* sql`ALTER TABLE schedules ADD COLUMN place TEXT NOT NULL DEFAULT 'here'`;
  yield* sql`ALTER TABLE schedules ADD COLUMN runner_id TEXT`;
  yield* sql`
    UPDATE schedules
    SET place = 'clone',
      runner_id = bot_id,
      bot_id = (SELECT cloned_from FROM bots WHERE bots.id = schedules.bot_id)
    WHERE bot_id IN (
      SELECT clone.id FROM bots AS clone JOIN bots AS parent ON parent.id = clone.cloned_from
    )
  `;
});

const projectOrder = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  // The operator orders the projects by hand. Existing projects keep the order of their creation.
  yield* sql`ALTER TABLE projects ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0`;
  yield* sql`UPDATE projects SET sort_order = (SELECT COUNT(*) FROM projects AS earlier WHERE earlier.created_at <= projects.created_at)`;

  // Personal has no project row, so its place in that order lives here. Without a row it comes last.
  yield* sql`CREATE TABLE settings (key TEXT PRIMARY KEY, value INTEGER NOT NULL)`;
});

const pins = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  // A pinned bot shows at the top of the sidebar instead of in its group. It keeps its project.
  yield* sql`ALTER TABLE bots ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0`;
});

const pushDevices = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  // A phone registers its Expo push token, so the server can tell it that a bot finished.
  yield* sql`CREATE TABLE push_devices (token TEXT PRIMARY KEY, created_at INTEGER NOT NULL)`;
});

const peers = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  // A linked server, by its normalized tailnet address. Bots of the two servers reach each other.
  yield* sql`CREATE TABLE peers (url TEXT PRIMARY KEY, created_at INTEGER NOT NULL)`;
});

const mutes = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  // A muted bot calls the operator only when it waits for them.
  yield* sql`ALTER TABLE bots ADD COLUMN muted INTEGER NOT NULL DEFAULT 0`;
});

const replies = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  // The message that a reply answers, as JSON. A message never changes, so the copy stays right.
  yield* sql`ALTER TABLE messages ADD COLUMN reply_to TEXT`;
});

const unfinishedWork = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  // What the bot still had to do, as JSON, so it can go on after a server restart. An idle bot has none.
  yield* sql`ALTER TABLE threads ADD COLUMN unfinished_work TEXT`;
});

/** Runs the pending migrations when the server starts. */
export const MigrationsLayer = SqliteMigrator.layer({
  loader: SqliteMigrator.fromRecord({
    "0001_initial": initial,
    "0002_projects": projects,
    "0003_attachments": attachments,
    "0004_traces": traces,
    "0005_characters": characters,
    "0006_unread": unread,
    "0007_skills": skills,
    "0008_clones": clones,
    "0009_sort_order": sortOrder,
    "0010_resume": resume,
    "0011_search": search,
    "0012_mirrors": mirrors,
    "0013_project_order": projectOrder,
    "0014_pins": pins,
    "0015_push_devices": pushDevices,
    "0016_peers": peers,
    "0017_mutes": mutes,
    "0018_replies": replies,
    "0019_unfinished_work": unfinishedWork,
  }),
});
