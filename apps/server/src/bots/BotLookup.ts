import type { BotId } from "@clots/contracts";

import type { StoredBot } from "./BotRepository.ts";

/**
 * Lists the bots that a bot reaches with the clots tools: those in its project now, and itself.
 * Bots without a project are a group of their own.
 */
export const botsInProjectOf = (bots: ReadonlyArray<StoredBot>, callerId: BotId) => {
  const caller = bots.find((bot) => bot.id === callerId);

  return caller === undefined ? [] : bots.filter((bot) => bot.projectId === caller.projectId);
};

/**
 * Finds a bot that the caller reaches, by its id or by its name, which the operator writes as `@Name`.
 * Gives the reason for the caller when the reference does not point to exactly one bot.
 */
export const lookUpBot = (
  bots: ReadonlyArray<StoredBot>,
  callerId: BotId,
  reference: string,
): StoredBot | string => {
  const reachable = botsInProjectOf(bots, callerId);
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
