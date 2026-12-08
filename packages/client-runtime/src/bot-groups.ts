import type { BotId, BotSummary, Project } from "@clots/contracts";

/** The group of the bots without a project. The other groups use their project id. */
export const PERSONAL = "personal";

/** The group of the pinned bots. A pinned bot keeps its project, but shows only here. */
export const PINNED = "pinned";

/** Names the storage key that marks a group as closed. */
export const groupClosedKey = (group: string) => `clots.groupClosed.${group}`;

/** The ids of the top-level bot rows of each group, in the order that the bot list shows them. */
export type BotGroups = Readonly<Record<string, ReadonlyArray<BotId>>>;

/** A top-level row of a group: a bot and the clones that it orchestrates. */
export interface BotRow {
  readonly bot: BotSummary;
  readonly clones: ReadonlyArray<BotSummary>;
}

/** Checks whether a bot needs the operator, because it waits for an answer or has an unread reply. */
export const needsOperator = (bot: BotSummary) => bot.status === "waiting" || bot.unread;

/** Gives the mood of a bot's character: an idle bot with an unread reply calls the operator, as a bot that waits does. */
export const moodOf = (bot: BotSummary) =>
  bot.status === "idle" && bot.unread ? "waiting" : bot.status;

const groupOfBot = (bot: BotSummary) => (bot.pinned ? PINNED : (bot.projectId ?? PERSONAL));

/** Checks whether a bot shows under its orchestrator, which is the case when both are in the same group. */
const isGroupedClone = (bots: ReadonlyArray<BotSummary>, bot: BotSummary) => {
  const orchestrator = bots.find((other) => other.id === bot.clonedFrom);

  return orchestrator !== undefined && groupOfBot(orchestrator) === groupOfBot(bot);
};

/** Lists the groups in the order of the bot list: the projects, with Personal after the first `personalIndex` of them. */
export const groupOrder = (projects: ReadonlyArray<Project>, personalIndex: number) => {
  const order = projects.map((project) => project.id);
  order.splice(personalIndex, 0, PERSONAL);

  return order;
};

/** Sorts the bots into their groups. A clone in the group of its orchestrator is not a top-level row. */
export const groupBots = (
  bots: ReadonlyArray<BotSummary>,
  projects: ReadonlyArray<Project>,
): BotGroups =>
  Object.fromEntries(
    [...projects.map((project) => project.id), PERSONAL, PINNED].map((group) => [
      group,
      bots
        .filter((bot) => groupOfBot(bot) === group && !isGroupedClone(bots, bot))
        .map((bot) => bot.id),
    ]),
  );

/** Builds the rows of a group from the ids of its top-level bots, each with the clones that show under it. */
export const botRows = (
  bots: ReadonlyArray<BotSummary>,
  botIds: ReadonlyArray<BotId>,
): ReadonlyArray<BotRow> =>
  botIds.flatMap((botId) => {
    const bot = bots.find((other) => other.id === botId);
    if (bot === undefined) {
      return [];
    }

    return [
      {
        bot,
        clones: bots.filter((clone) => clone.clonedFrom === botId && isGroupedClone(bots, clone)),
      },
    ];
  });

/** Lists the unread bots of a project, which its "Mark all as read" marks. */
export const unreadInProject = (bots: ReadonlyArray<BotSummary>, projectId: string) =>
  bots.filter((bot) => bot.projectId === projectId && bot.unread);

/** Lists the unread bots among a bot and its clones, which the bot's "Mark all as read" marks. */
export const unreadInFamily = (bots: ReadonlyArray<BotSummary>, botId: BotId) =>
  bots.filter((bot) => (bot.id === botId || bot.clonedFrom === botId) && bot.unread);

/** A section of the inbox view, most urgent first. */
export type InboxSection = "needs-you" | "new" | "working" | "done";

/** The sections of the inbox view in the order that it shows them. */
const INBOX_ORDER: ReadonlyArray<InboxSection> = ["needs-you", "new", "working", "done"];

/** The heading of each section of the inbox view. */
export const INBOX_SECTION_NAMES: Readonly<Record<InboxSection, string>> = {
  "needs-you": "Needs you",
  new: "New",
  working: "Working",
  done: "Done",
};

/** Names the inbox section of one bot. A read bot that does not work is done, so reading it settles it. */
const inboxSectionOf = (bot: BotSummary): InboxSection => {
  if (bot.status === "waiting") {
    return "needs-you";
  }

  if (bot.unread) {
    return "new";
  }

  return bot.status === "working" ? "working" : "done";
};

/**
 * Sorts rows into the sections of the inbox view, and leaves out the empty sections. A row goes to
 * the most urgent section of its bot and its clones, so a clone that waits brings its parent up.
 * Inside a section, the newest message comes first. The caller leaves out the pinned rows.
 */
export const inboxSections = (rows: ReadonlyArray<BotRow>) => {
  const sectionOf = (row: BotRow) =>
    Math.min(...[row.bot, ...row.clones].map((bot) => INBOX_ORDER.indexOf(inboxSectionOf(bot))));
  const newestFirst = [...rows].sort(
    (a, b) => (b.bot.lastMessageAt ?? 0) - (a.bot.lastMessageAt ?? 0),
  );

  return INBOX_ORDER.map((id, index) => ({
    id,
    rows: newestFirst.filter((row) => sectionOf(row) === index),
  })).filter((section) => section.rows.length > 0);
};
