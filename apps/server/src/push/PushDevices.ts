import { Context, Effect, Layer } from "effect";
import { SqlClient } from "effect/sql";

/** Keeps the phones that get a notification when a bot finishes. A phone is its Expo push token. */
export class PushDevices extends Context.Service<
  PushDevices,
  {
    readonly list: Effect.Effect<ReadonlyArray<string>>;
    /** Adds a phone. A phone that registers again stays one row. */
    register(token: string): Effect.Effect<void>;
    remove(token: string): Effect.Effect<void>;
  }
>()("clots/push/PushDevices") {
  static readonly layer = Layer.effect(
    PushDevices,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;

      return PushDevices.of({
        list: sql<{ token: string }>`SELECT token FROM push_devices`.pipe(
          Effect.map((rows) => rows.map((row) => row.token)),
          Effect.orDie,
        ),

        register: (token) =>
          sql`INSERT OR IGNORE INTO push_devices (token, created_at) VALUES (${token}, ${Date.now()})`.pipe(
            Effect.asVoid,
            Effect.orDie,
          ),

        remove: (token) =>
          sql`DELETE FROM push_devices WHERE token = ${token}`.pipe(Effect.asVoid, Effect.orDie),
      });
    }),
  );
}
