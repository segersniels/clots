import type { BotSummary } from "./domain.ts";

/**
 * Finds the bots that the operator must hear about since the last bot list: a bot whose turn ended,
 * also while its work in the background runs on, and a bot that started to wait for the operator.
 * A muted bot is heard only when it waits.
 */
export const botsToNotify = (
  before: ReadonlyArray<BotSummary>,
  bots: ReadonlyArray<BotSummary>,
): ReadonlyArray<BotSummary> =>
  bots.filter((bot) => {
    const previous = before.find((candidate) => candidate.id === bot.id);

    // A bot that the last list did not have shows its state, not a change.
    if (previous === undefined) {
      return false;
    }

    const turnEnded = bot.turnEndedAt !== undefined && bot.turnEndedAt !== previous.turnEndedAt;
    const startedWaiting = bot.status === "waiting" && previous.status !== "waiting";

    return startedWaiting || (turnEnded && bot.muted !== true);
  });

/**
 * Checks whether the badge of an app icon counts the bot: the operator marked it as unread, or it
 * waits for the operator. A notification about a waiting bot must not leave an empty badge.
 */
export const countsInBadge = (bot: BotSummary): boolean => bot.unread || bot.status === "waiting";
