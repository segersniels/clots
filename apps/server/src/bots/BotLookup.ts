import type { BotId } from "@clots/contracts";

/** The fields of a bot that the lookup reads. A bot of this server and a bot of a linked server both have them. */
interface ReachableBot {
  readonly id: BotId;
  readonly name: string;
  readonly projectId: string | null;
  readonly projectName: string | null;
}

/**
 * Lists the bots that a bot reaches with the clots tools: those in its project now, and itself.
 * Bots without a project are a group of their own. A linked server's ids are its own, so its bots
 * are reached by the project name instead, Personal with Personal.
 */
export const botsInProjectOf = <Bot extends ReachableBot>(
  bots: ReadonlyArray<Bot>,
  callerId: BotId,
  linkedBots: ReadonlyArray<Bot> = [],
) => {
  const caller = bots.find((bot) => bot.id === callerId);
  if (caller === undefined) {
    return [];
  }

  return [
    ...bots.filter((bot) => bot.projectId === caller.projectId),
    ...linkedBots.filter((bot) => bot.projectName === caller.projectName),
  ];
};

/**
 * Finds a bot that the caller reaches, by its id or by its name, which the operator writes as `@Name`.
 * Gives the reason for the caller when the reference does not point to exactly one bot.
 */
export const lookUpBot = <Bot extends ReachableBot>(
  bots: ReadonlyArray<Bot>,
  callerId: BotId,
  reference: string,
  linkedBots: ReadonlyArray<Bot> = [],
): Bot | string => {
  const reachable = botsInProjectOf(bots, callerId, linkedBots);
  const byId = reachable.find((bot) => bot.id === reference);

  if (byId !== undefined) {
    return byId;
  }

  const name = reference.replace(/^@/, "").toLowerCase();
  const [named, ...others] = reachable.filter((bot) => bot.name.toLowerCase() === name);

  if (named === undefined) {
    return `No bot in your project has the name or id ${reference}. You reach only the bots of your own project, which list_bots shows.`;
  }

  // The operator can give two bots of a project the same name, and a guess could reach the wrong one.
  if (others.length > 0) {
    const ids = [named, ...others].map((bot) => bot.id).join(", ");

    return `More than one bot in your project is called ${named.name}. Use an id instead: ${ids}.`;
  }

  return named;
};

/**
 * Checks whether a bot in the project of `botId` has a name already. Bots find each other by name,
 * so two of them must not share one. Pass the bot itself as `renamed` when it is the one to get the name.
 */
export const isNameTaken = (
  bots: ReadonlyArray<ReachableBot>,
  botId: BotId,
  name: string,
  renamed?: BotId,
) =>
  botsInProjectOf(bots, botId).some(
    (bot) => bot.id !== renamed && bot.name.toLowerCase() === name.toLowerCase(),
  );
