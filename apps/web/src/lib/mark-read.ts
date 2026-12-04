import type { BotId, BotSummary } from "@clots/contracts";

/** Lists the unread bots of a project, which its "Mark all as read" marks. */
export const unreadInProject = (bots: ReadonlyArray<BotSummary>, projectId: string) =>
  bots.filter((bot) => bot.projectId === projectId && bot.unread);

/** Lists the unread bots among a bot and its clones, which the bot's "Mark all as read" marks. */
export const unreadInFamily = (bots: ReadonlyArray<BotSummary>, botId: BotId) =>
  bots.filter((bot) => (bot.id === botId || bot.clonedFrom === botId) && bot.unread);
