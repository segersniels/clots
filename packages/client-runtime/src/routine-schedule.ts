/** The value of the schedule choice that opens the field for a cron expression. */
export const CUSTOM_SCHEDULE = "custom";

/** The schedules that the form offers. `rule` is how often a preset runs, without its time, for the row. */
export const SCHEDULE_PRESETS = [
  { label: "Every day, 9:00 AM", value: "0 9 * * *", rule: "every day" },
  { label: "Weekdays, 9:00 AM", value: "0 9 * * 1-5", rule: "weekdays" },
  { label: "Weekdays, 6:00 PM", value: "0 18 * * 1-5", rule: "weekdays" },
  { label: "Every hour", value: "0 * * * *", rule: "every hour" },
  { label: "Mondays, 9:00 AM", value: "0 9 * * 1", rule: "mondays" },
];

/** The schedule of a new routine. */
export const DEFAULT_SCHEDULE = SCHEDULE_PRESETS[1]!.value;

/** Checks whether the server refused a clone, because the bot has the most clones already. */
export const isTooManyClones = (error: unknown) =>
  typeof error === "object" && error !== null && "_tag" in error && error._tag === "TooManyClones";

/** Describes how often a routine runs, such as "weekdays". A cron expression without a preset shows as it is. */
export const scheduleRule = (cron: string) =>
  SCHEDULE_PRESETS.find((preset) => preset.value === cron)?.rule ?? cron;
