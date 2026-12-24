import {
  MARKDOWN_CODE,
  splitReferences,
  type KnownNames,
  type BotId,
  type BotSummary,
  type Project,
  type ReferenceKind,
} from "@clots/contracts";

export {
  knownNames,
  splitReferences,
  type KnownNames,
  type MessagePart,
  type ReferenceKind,
} from "@clots/contracts";

/** A reference that the operator is typing: `$ani` or `/ani` for a skill, `@Eng` for a bot. */
export interface ReferenceQuery {
  readonly kind: ReferenceKind;
  /** The index of the `$`, `/` or `@` that opened the reference. */
  readonly start: number;
  readonly query: string;
}

/**
 * Finds the reference that the caret is in. A second slash makes the word a path, and `$5` is an
 * amount of money, so neither one opens the picker.
 */
export const findReferenceQuery = (text: string, caret: number): ReferenceQuery | null => {
  let start = caret;
  while (start > 0 && !/\s/.test(text[start - 1]!)) {
    start -= 1;
  }

  const match = /^([$/@])([\w:.-]*)$/.exec(text.slice(start, caret));

  if (match === null) {
    return null;
  }

  const [, trigger, query] = match as unknown as [string, string, string];

  if (trigger === "$" && /^\d/.test(query)) {
    return null;
  }

  return { kind: trigger === "@" ? "bot" : "skill", start, query };
};

/** Orders items for a query: names that start with it first, then the other names and descriptions that contain it. */
export const matchItems = <T extends { readonly name: string; readonly description: string }>(
  items: ReadonlyArray<T>,
  query: string,
): ReadonlyArray<T> => {
  const needle = query.toLowerCase();
  const startsWith: T[] = [];
  const contains: T[] = [];

  for (const item of items) {
    const name = item.name.toLowerCase();
    if (name.startsWith(needle)) {
      startsWith.push(item);
    } else if (name.includes(needle) || item.description.toLowerCase().includes(needle)) {
      contains.push(item);
    }
  }

  return [...startsWith, ...contains];
};

type ProjectName = Pick<Project, "id" | "name">;

const projectNameOf = (bot: BotSummary, projects: ReadonlyArray<ProjectName>) =>
  projects.find(({ id }) => id === bot.projectId)?.name ?? "Personal";

/** Names a bot in a mention. The project follows a name that a bot of another project has too, such as `Engineer (Site)`. */
const mentionName = (
  bot: BotSummary,
  bots: ReadonlyArray<BotSummary>,
  projects: ReadonlyArray<ProjectName>,
) =>
  bots.some((other) => other.name === bot.name && other.projectId !== bot.projectId)
    ? `${bot.name} (${projectNameOf(bot, projects)})`
    : bot.name;

/** A bot that a text can mention, as the picker lists it. */
export interface MentionableBot {
  readonly bot: BotSummary;
  readonly description: string;
  /** The name that goes into the text after the `@`. */
  readonly mention: string;
}

/**
 * Lists the bots that a text for a bot can mention, by the rule of the server: a Personal bot reaches
 * the bots of all projects, and a project bot only its own project. The list of a Personal bot names
 * the project of each bot, because bots of several projects can share a name.
 */
export const mentionableBots = (
  bots: ReadonlyArray<BotSummary>,
  projects: ReadonlyArray<ProjectName>,
  botId: BotId | null,
  projectId: string | null,
): ReadonlyArray<MentionableBot> => {
  const others = bots.filter((bot) => bot.id !== botId);
  if (projectId !== null) {
    return others
      .filter((bot) => bot.projectId === projectId)
      .map((bot) => ({ bot, description: bot.statusLine, mention: bot.name }));
  }

  return others.map((bot) => ({
    bot,
    description: `${projectNameOf(bot, projects)} · ${bot.statusLine}`,
    mention: mentionName(bot, bots, projects),
  }));
};

/**
 * Lists the bots by the names that a mention can have, so that a chip finds the character of its bot
 * by the name. A shared name alone means the bot of the thread's own project, so those bots come
 * first. The Personal bots come next, because only they reach other projects. With the project, such as `Engineer (Site)`, it means the bot of that project.
 */
export const botsByMention = (
  bots: ReadonlyArray<BotSummary>,
  projects: ReadonlyArray<ProjectName>,
  projectId: string | null,
): ReadonlyArray<BotSummary> => [
  ...bots.filter((bot) => bot.projectId === projectId),
  ...bots.filter((bot) => bot.projectId !== projectId && bot.projectId === null),
  ...bots.filter((bot) => bot.projectId !== projectId && bot.projectId !== null),
  ...bots.flatMap((bot) => {
    const name = mentionName(bot, bots, projects);

    return name === bot.name ? [] : [{ ...bot, name }];
  }),
];

/** Marks inline code that stands for a chip. The parser never reads a chip's own text, which can hold markdown characters. */
export const CHIP_MARK = "\uE000";

/**
 * Prepares a message for the markdown parser. Each reference outside code becomes inline code that
 * names its chip: the chip mark and the index of the chip in `chips`. In what the operator `typed`,
 * each line break stays a line break. A bot writes markdown, where a single line break joins the
 * lines.
 */
export const prepareReferences = (text: string, known: KnownNames, typed: boolean) => {
  const chips: Array<{ kind: ReferenceKind; name: string }> = [];
  const outsideCode = (part: string) =>
    splitReferences(part, known)
      .map(({ text: piece, reference }) => {
        if (reference === null) {
          return typed ? piece.replaceAll(/(?<!\n)\n(?!\n)/g, "  \n") : piece;
        }

        chips.push(reference);

        return `\`${CHIP_MARK}${chips.length - 1}\``;
      })
      .join("");

  let prepared = "";
  let from = 0;

  for (const match of text.matchAll(MARKDOWN_CODE)) {
    prepared += outsideCode(text.slice(from, match.index)) + match[0];
    from = match.index + match[0].length;
  }

  return { markdown: prepared + outsideCode(text.slice(from)), chips };
};
