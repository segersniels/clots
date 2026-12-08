import type { Project, ProjectList } from "@clots/contracts";
import { Context, Effect, Layer, PubSub } from "effect";
import { SqlClient } from "effect/sql";

/** The settings key that holds the place of Personal in the project order. */
const PERSONAL_SORT_ORDER = "personal_sort_order";

export class ProjectRepository extends Context.Service<
  ProjectRepository,
  {
    /** Lists the projects in the operator's order, with the place of Personal among them. */
    readonly list: Effect.Effect<ProjectList>;
    /** Adds a project below the last project. */
    create(name: string, directory: string | null): Effect.Effect<Project>;
    rename(projectId: string, name: string): Effect.Effect<void>;
    /**
     * Changes the directory of the project. Its bots forget their sessions when the directory changes,
     * because Claude Code stores a session under its directory.
     */
    setDirectory(projectId: string, directory: string | null): Effect.Effect<void>;
    /** Puts the projects in this order, with Personal after the first `personalIndex` of them. */
    reorder(projectIds: ReadonlyArray<string>, personalIndex: number): Effect.Effect<void>;
    /**
     * Deletes the project. Its bots move to no project. A bot that worked in the project directory
     * also forgets its session, because Claude Code stores a session under its directory.
     */
    remove(projectId: string): Effect.Effect<void>;
    /** Fires after each write, so that clients can read the list again. */
    readonly changes: PubSub.PubSub<void>;
  }
>()("clots/projects/ProjectRepository") {
  static readonly layer = Layer.effect(
    ProjectRepository,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const changes = yield* PubSub.unbounded<void>();

      return ProjectRepository.of({
        changes,

        list: Effect.gen(function* () {
          const rows = yield* sql<Project & { sortOrder: number }>`
            SELECT id, name, directory, sort_order AS sortOrder FROM projects ORDER BY sort_order, created_at
          `;
          const [personal] = yield* sql<{ value: number }>`
            SELECT value FROM settings WHERE key = ${PERSONAL_SORT_ORDER}
          `;
          const projects = rows.map(({ id, name, directory }) => ({ id, name, directory }));
          const personalIndex =
            personal === undefined
              ? projects.length
              : rows.filter((row) => row.sortOrder < personal.value).length;

          return { projects, personalIndex };
        }).pipe(Effect.orDie),

        create: (name, directory) => {
          const project: Project = { id: crypto.randomUUID(), name, directory };

          return sql`
            INSERT INTO projects (id, name, directory, sort_order, created_at)
            SELECT ${project.id}, ${name}, ${directory}, COALESCE(MAX(sort_order), 0) + 1, ${Date.now()}
            FROM projects
          `.pipe(
            Effect.orDie,
            Effect.andThen(PubSub.publish(changes, undefined)),
            Effect.as(project),
          );
        },

        rename: (projectId, name) =>
          sql`UPDATE projects SET name = ${name} WHERE id = ${projectId}`.pipe(
            Effect.orDie,
            Effect.andThen(PubSub.publish(changes, undefined)),
            Effect.asVoid,
          ),

        setDirectory: (projectId, directory) =>
          Effect.gen(function* () {
            yield* sql`
              UPDATE threads SET sdk_session_id = NULL
              WHERE bot_id IN (SELECT id FROM bots WHERE project_id = ${projectId})
                AND COALESCE((SELECT directory FROM projects WHERE id = ${projectId}), '') != COALESCE(${directory}, '')
            `;
            yield* sql`UPDATE projects SET directory = ${directory} WHERE id = ${projectId}`;
          }).pipe(
            sql.withTransaction,
            Effect.orDie,
            Effect.andThen(PubSub.publish(changes, undefined)),
            Effect.asVoid,
          ),

        reorder: (projectIds, personalIndex) =>
          Effect.gen(function* () {
            // Personal takes the place at its index, and the projects from there on move one down.
            for (const [index, projectId] of projectIds.entries()) {
              const sortOrder = index < personalIndex ? index : index + 1;
              yield* sql`UPDATE projects SET sort_order = ${sortOrder} WHERE id = ${projectId}`;
            }

            // Personal at the end keeps no place, so a new project still goes above it.
            if (personalIndex >= projectIds.length) {
              yield* sql`DELETE FROM settings WHERE key = ${PERSONAL_SORT_ORDER}`;
            } else {
              yield* sql`
                INSERT INTO settings (key, value) VALUES (${PERSONAL_SORT_ORDER}, ${personalIndex})
                ON CONFLICT (key) DO UPDATE SET value = excluded.value
              `;
            }
          }).pipe(
            sql.withTransaction,
            Effect.orDie,
            Effect.andThen(PubSub.publish(changes, undefined)),
            Effect.asVoid,
          ),

        remove: (projectId) =>
          Effect.gen(function* () {
            yield* sql`
              UPDATE threads SET sdk_session_id = NULL
              WHERE bot_id IN (SELECT id FROM bots WHERE project_id = ${projectId})
                AND (SELECT directory FROM projects WHERE id = ${projectId}) IS NOT NULL
            `;
            yield* sql`UPDATE bots SET project_id = NULL WHERE project_id = ${projectId}`;
            yield* sql`DELETE FROM projects WHERE id = ${projectId}`;
          }).pipe(
            sql.withTransaction,
            Effect.orDie,
            Effect.andThen(PubSub.publish(changes, undefined)),
            Effect.asVoid,
          ),
      });
    }),
  );
}
