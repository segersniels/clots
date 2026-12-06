/** What a reference in a message points at. */
export type ReferenceKind = "skill" | "bot";

/** A piece of a message: plain text, or a reference to a known skill or bot. */
export interface MessagePart {
  readonly text: string;
  readonly reference: { readonly kind: ReferenceKind; readonly name: string } | null;
}

/** The names that a message can refer to. */
export interface KnownNames {
  readonly skills: ReadonlySet<string>;
  /** Bot names, longest first, so that "Kill Team" wins over "Kill". */
  readonly bots: ReadonlyArray<string>;
}

/** Builds the known names. Bot names go longest first, because a name can contain a shorter one. */
export const knownNames = (skills: Iterable<string>, bots: Iterable<string>): KnownNames => ({
  skills: new Set(skills),
  bots: [...bots].sort((a, b) => b.length - a.length),
});

/**
 * Matches a character that can come right before a reference: a space, or markdown that wraps the
 * reference, such as `**@Bob**` or `(@Bob)`. A letter or a dot before it makes an address or a path.
 */
const REFERENCE_START = /[\s*_~([{"'“‘]/;

/** Finds a reference to a known skill or bot that starts at `index`. A reference starts a word. */
const referenceAt = (text: string, index: number, known: KnownNames) => {
  if (index > 0 && !REFERENCE_START.test(text[index - 1]!)) {
    return null;
  }

  if (text[index] === "/" || text[index] === "$") {
    const name = /^[a-zA-Z0-9](?:[\w:.-]*\w)?/.exec(text.slice(index + 1))?.[0];

    return name !== undefined && known.skills.has(name) ? { kind: "skill" as const, name } : null;
  }

  if (text[index] === "@") {
    const name = known.bots.find(
      (bot) => text.startsWith(bot, index + 1) && !/\w/.test(text[index + 1 + bot.length] ?? ""),
    );

    return name === undefined ? null : { kind: "bot" as const, name };
  }

  return null;
};

/** Splits a message into plain text and references. A `/word`, `$word` or `@word` that names nothing known stays plain text. */
export const splitReferences = (text: string, known: KnownNames): ReadonlyArray<MessagePart> => {
  const parts: MessagePart[] = [];
  let plainFrom = 0;

  for (let index = 0; index < text.length; index += 1) {
    const reference = referenceAt(text, index, known);

    if (reference === null) {
      continue;
    }

    if (index > plainFrom) {
      parts.push({ text: text.slice(plainFrom, index), reference: null });
    }

    const end = index + reference.name.length + 1;
    parts.push({ text: text.slice(index, end), reference });
    plainFrom = end;
    index = end - 1;
  }

  if (plainFrom < text.length) {
    parts.push({ text: text.slice(plainFrom), reference: null });
  }

  return parts;
};

/** Matches fenced and inline code, where a reference stays plain text. */
export const MARKDOWN_CODE = /```[\s\S]*?(?:```|$)|`[^`\n]*`/g;
