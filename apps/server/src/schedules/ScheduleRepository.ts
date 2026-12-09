import type { BotId, RoutinePlace, Schedule } from "@clots/contracts";
import { Context, Cron, Effect, Layer, PubSub, Result } from "effect";
import { SqlClient } from "effect/sql";

/** Routines use the time zone of the host, so "every day at 8:00" means 8:00 for the operator. */
export const HOST_TIME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Computes the next run of a cron expression. Returns `undefined` when the expression is not valid. */
export const nextRunAt = (cron: string, now: number): number | undefined => {
  const parsed = Cron.parse(cron, HOST_TIME_ZONE);
  if (Result.isFailure(parsed)) {
    return undefined;
  }

  return Cron.next(parsed.success, now).getTime();
};

interface ScheduleRow extends Omit<Schedule, "paused"> {
  readonly paused: number;
}

const toSchedule = (row: ScheduleRow): Schedule => ({ ...row, paused: row.paused === 1 });

export class ScheduleRepository extends Context.Service<
  ScheduleRepository,
  {
    /** Lists the routines of a bot: the ones it owns, or for a clone, the one it runs. */
    list(botId: BotId): Effect.Effect<ReadonlyArray<Schedule>>;
    find(id: string): Effect.Effect<Schedule | undefined>;
    /** Lists the schedules whose run time passed, including the paused ones. */
    due(now: number): Effect.Effect<ReadonlyArray<Schedule>>;
    /** Adds a routine of a bot. A routine with place "clone" gets its clone at its first run. */
    create(
      botId: BotId,
      cron: string,
      prompt: string,
      nextRunAt: number,
      place: RoutinePlace,
    ): Effect.Effect<Schedule>;
    /** Changes what a routine sends and when. Its paused state stays. */
    update(id: string, cron: string, prompt: string, nextRunAt: number): Effect.Effect<void>;
    setPaused(id: string, paused: boolean): Effect.Effect<void>;
    setNextRunAt(id: string, nextRunAt: number): Effect.Effect<void>;
    /** Sets where a routine runs, and the clone that runs it for place "clone". */
    setPlace(id: string, place: RoutinePlace, runnerId: BotId | null): Effect.Effect<void>;
    remove(id: string): Effect.Effect<void>;
    /** Fires with the affected bot id (or `null` for a global change) after each write. */
    readonly changes: PubSub.PubSub<BotId | null>;
  }
>()("clots/schedules/ScheduleRepository") {
  static readonly layer = Layer.effect(
    ScheduleRepository,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const changes = yield* PubSub.unbounded<BotId | null>();

      const columns = sql`id, bot_id AS botId, place, runner_id AS runnerId, cron, prompt, paused, next_run_at AS nextRunAt`;

      /** Bot ids attached to a modified schedule row, used to target `changes` notifications. */
      interface AffectedSchedule {
        readonly botId: BotId;
        readonly runnerId: BotId | null;
      }

      /** Notifies each distinct affected bot so schedule watchers of other bots stay quiet. */
      const notify = (botIds: ReadonlyArray<BotId | null>) =>
        Effect.forEach(
          new Set(botIds.filter((id): id is BotId => id !== null)),
          (botId) => PubSub.publish(changes, botId),
          { discard: true },
        );

      const writeReturning = (statement: Effect.Effect<ReadonlyArray<AffectedSchedule>, unknown>) =>
        statement.pipe(
          Effect.orDie,
          Effect.flatMap((rows) => notify(rows.flatMap((row) => [row.botId, row.runnerId]))),
        );

      return ScheduleRepository.of({
        changes,

        list: (botId) =>
          sql<ScheduleRow>`
            SELECT ${columns} FROM schedules
            WHERE bot_id = ${botId} OR runner_id = ${botId}
            ORDER BY next_run_at
          `.pipe(
            Effect.map((rows) => rows.map(toSchedule)),
            Effect.orDie,
          ),

        find: (id) =>
          sql<ScheduleRow>`SELECT ${columns} FROM schedules WHERE id = ${id}`.pipe(
            Effect.map((rows) => (rows[0] === undefined ? undefined : toSchedule(rows[0]))),
            Effect.orDie,
          ),

        due: (now) =>
          sql<ScheduleRow>`
            SELECT ${columns} FROM schedules WHERE next_run_at <= ${now}
          `.pipe(
            Effect.map((rows) => rows.map(toSchedule)),
            Effect.orDie,
          ),

        create: (botId, cron, prompt, nextRunAt, place) => {
          const schedule: Schedule = {
            id: crypto.randomUUID(),
            botId,
            place,
            runnerId: null,
            cron,
            prompt,
            paused: false,
            nextRunAt,
          };

          return sql`
            INSERT INTO schedules (id, bot_id, place, runner_id, cron, prompt, next_run_at)
            VALUES (
              ${schedule.id}, ${botId}, ${schedule.place}, ${schedule.runnerId}, ${cron}, ${prompt}, ${nextRunAt}
            )
          `.pipe(Effect.orDie, Effect.andThen(notify([botId])), Effect.as(schedule));
        },

        update: (id, cron, prompt, nextRunAt) =>
          writeReturning(
            sql<AffectedSchedule>`
              UPDATE schedules SET cron = ${cron}, prompt = ${prompt}, next_run_at = ${nextRunAt}
              WHERE id = ${id}
              RETURNING bot_id AS botId, runner_id AS runnerId
            `,
          ),

        setPaused: (id, paused) =>
          writeReturning(
            sql<AffectedSchedule>`
              UPDATE schedules SET paused = ${paused ? 1 : 0}
              WHERE id = ${id}
              RETURNING bot_id AS botId, runner_id AS runnerId
            `,
          ),

        setNextRunAt: (id, nextRunAt) =>
          writeReturning(
            sql<AffectedSchedule>`
              UPDATE schedules SET next_run_at = ${nextRunAt}
              WHERE id = ${id}
              RETURNING bot_id AS botId, runner_id AS runnerId
            `,
          ),

        setPlace: (id, place, runnerId) =>
          Effect.gen(function* () {
            const before = yield* sql<AffectedSchedule>`
              SELECT bot_id AS botId, runner_id AS runnerId FROM schedules WHERE id = ${id}
            `;

            if (before[0] === undefined) {
              return undefined;
            }

            yield* sql`
              UPDATE schedules SET place = ${place}, runner_id = ${runnerId} WHERE id = ${id}
            `;

            return before[0];
          }).pipe(
            sql.withTransaction,
            Effect.orDie,
            Effect.flatMap((before) =>
              before === undefined
                ? Effect.void
                : notify([before.botId, before.runnerId, runnerId]),
            ),
          ),

        remove: (id) =>
          writeReturning(
            sql<AffectedSchedule>`
              DELETE FROM schedules WHERE id = ${id}
              RETURNING bot_id AS botId, runner_id AS runnerId
            `,
          ),
      });
    }),
  );
}
