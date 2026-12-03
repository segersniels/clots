import { Duration, Effect, Schedule } from "effect";

/** The longest first wait before a server that does not answer gets its next try. */
const BASE_DELAY_MS = 1_000;

/**
 * The longest wait between two tries. A server that sleeps or is off the tailnet costs the phone a
 * connection attempt through the Tailscale extension at most this often.
 */
const MAX_DELAY_MS = 300_000;

/**
 * Gives the wait before the next try after `failures` failed tries in a row. The wait doubles with
 * each failure up to `MAX_DELAY_MS`, and `random` spreads it over the upper half, so servers that
 * went away together do not all try again at the same moment.
 */
export const retryDelayMs = (failures: number, random: number) => {
  const ceiling = Math.min(MAX_DELAY_MS, BASE_DELAY_MS * 2 ** failures);

  return Math.round(ceiling / 2 + (ceiling / 2) * random);
};

/** The retry policy of a server connection that waits longer after each failure, and that the app can wake. */
export interface Backoff {
  readonly policy: Schedule.Schedule<number, unknown>;
  /** Starts the waits over and ends the current wait, so the next try starts now. */
  wake(): void;
  /** Starts the waits over, as after a connection that worked. */
  reset(): void;
}

/** Makes a backoff whose waits follow `retryDelayMs`. `random` is replaceable for tests. */
export const makeBackoff = (random: () => number = Math.random): Backoff => {
  let failures = 0;
  let endWait: (() => void) | undefined;

  /** Waits before the next try. The schedule waits itself and gives a zero delay, so a wake can end the wait early. */
  const wait = (delayMs: number) =>
    Effect.callback<void>((resume) => {
      const timer = setTimeout(() => resume(Effect.void), delayMs);
      endWait = () => resume(Effect.void);

      return Effect.sync(() => {
        clearTimeout(timer);
        endWait = undefined;
      });
    });

  const policy = Schedule.fromStep(
    Effect.succeed((_now: number, _input: unknown) => {
      const delayMs = retryDelayMs(failures, random());
      failures += 1;

      return wait(delayMs).pipe(
        Effect.andThen(() => {
          endWait = undefined;

          return Effect.succeed([failures, Duration.zero] as [number, Duration.Duration]);
        }),
      );
    }),
  );

  return {
    policy,
    wake: () => {
      failures = 0;
      endWait?.();
    },
    reset: () => {
      failures = 0;
    },
  };
};
