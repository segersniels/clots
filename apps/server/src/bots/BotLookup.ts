import type { BotId } from "@clots/contracts";

/** The fields of a bot that the lookup reads. A bot of this server and a bot of a linked server both have them. */
interface ReachableBot {
  readonly id: BotId;
  readonly name: string;
  readonly projectId: string | null;
  readonly projectName: string | null;
}

/** Lists the bots of a bot's own project, which it can clone, change and delete: those in its project now, and itself. */
export const botsInProjectOf = <Bot extends ReachableBot>(
  bots: ReadonlyArray<Bot>,
  callerId: BotId,
) => {
  const caller = bots.find((bot) => bot.id === callerId);

  return caller === undefined ? [] : bots.filter((bot) => bot.projectId === caller.projectId);
};

/**
 * Lists the bots that a bot can read and message. A Personal bot helps the operator with everything,
 * so it reaches the bots of all projects. A project bot reaches only its own project. A linked
 * server's ids are its own, so its bots are reached by the project name instead.
 */
export const reachableBots = <Bot extends ReachableBot>(
  bots: ReadonlyArray<Bot>,
  callerId: BotId,
  linkedBots: ReadonlyArray<Bot>,
) => {
  const caller = bots.find((bot) => bot.id === callerId);
  if (caller === undefined) {
    return [];
  }

  if (caller.projectId === null) {
    return [...bots, ...linkedBots];
  }

  return [
    ...botsInProjectOf(bots, callerId),
    ...linkedBots.filter((bot) => bot.projectName === caller.projectName),
  ];
};

/** Names the project of a bot for another bot. */
export const projectLabel = ({ projectName }: Pick<ReachableBot, "projectName">) =>
  projectName === null ? "no project" : `project ${projectName}`;

/**
 * Finds a bot in a list, by its id or by its name, which the operator writes as `@Name`. Gives the
 * reason for the caller when the reference does not point to exactly one bot.
 */
export const lookUpBot = <Bot extends ReachableBot>(
  candidates: ReadonlyArray<Bot>,
  reference: string,
): Bot | string => {
  const byId = candidates.find((bot) => bot.id === reference);

  if (byId !== undefined) {
    return byId;
  }

  const name = reference.replace(/^@/, "").toLowerCase();
  const [named, ...others] = candidates.filter((bot) => bot.name.toLowerCase() === name);

  if (named === undefined) {
    return `No bot that you can use here has the name or id ${reference}. You can read and message the bots that list_bots shows. You can clone, change or delete only the bots of your own project.`;
  }

  // Bots of one project or of several projects can have the same name, and a guess could reach the wrong one.
  if (others.length > 0) {
    const ids = [named, ...others].map((bot) => `${bot.id} (${projectLabel(bot)})`).join(", ");

    return `More than one bot is called ${named.name}. Use an id instead: ${ids}. If you do not know which one the operator means, ask.`;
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

/**
 * Names the sender of a message to another bot. When the receiver's project has a bot with the same
 * name, the sender's project follows it, such as `Bob (Personal)`. The clients know a bot by that name too.
 */
export const senderName = (
  bots: ReadonlyArray<ReachableBot>,
  sender: ReachableBot,
  receiver: ReachableBot,
) =>
  sender.projectId !== receiver.projectId && isNameTaken(bots, receiver.id, sender.name)
    ? `${sender.name} (${sender.projectName ?? "Personal"})`
    : sender.name;
