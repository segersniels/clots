import { Cron, Result } from "effect";

/** Computes the next run of a cron expression in a time zone. Gives nothing for an expression that is not valid. */
export const nextRunAt = (cron: string, now: number, timeZone: string) => {
  const parsed = Cron.parse(cron, timeZone);

  return Result.isFailure(parsed) ? undefined : Cron.next(parsed.success, now).getTime();
};
