/** Represents an inline run inside a Markdown block. */
export type InlineNode =
  | { type: "text"; value: string }
  | { type: "code"; value: string }
  | { type: "strong"; children: InlineNode[] }
  | { type: "em"; children: InlineNode[] }
  | { type: "link"; href: string; children: InlineNode[] };

/** Represents a rendered block in a parsed Markdown document. */
export type MarkdownBlock =
  | { type: "heading"; level: 1 | 2 | 3 | 4; id: string; text: string; children: InlineNode[] }
  | { type: "paragraph"; children: InlineNode[] }
  | { type: "code"; language: string; value: string }
  | { type: "callout"; kind: "note" | "tip" | "important" | "warning"; blocks: MarkdownBlock[] }
  | { type: "blockquote"; blocks: MarkdownBlock[] }
  | { type: "list"; ordered: boolean; items: MarkdownBlock[][] }
  | { type: "table"; headers: InlineNode[][]; rows: InlineNode[][][] }
  | {
      type: "picture";
      lightSrc: string;
      darkSrc?: string | undefined;
      alt: string;
      width?: string | undefined;
    }
  | { type: "hr" };

/** Summarizes a heading for the right-hand table of contents. */
export interface MarkdownHeading {
  level: 2 | 3;
  id: string;
  text: string;
}

/** Holds the parsed blocks and extracted headings of a Markdown document. */
export interface ParsedMarkdown {
  title: string;
  blocks: MarkdownBlock[];
  headings: MarkdownHeading[];
}

/** Converts heading text into a GitHub-compatible anchor slug. */
export function headingSlug(text: string): string {
  return text
    .toLowerCase()
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-");
}

/** Strips Markdown syntax from inline text so headings have clean plain-text labels. */
function plainText(text: string): string {
  return text
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/\\([<>[\]*_`])/g, "$1");
}

/** Rewrites relative doc links such as `./install.md#build-from-source` to `/docs/install#build-from-source`. */
export function rewriteDocHref(href: string): string {
  const match = href.match(/^\.\/([a-z0-9-]+)\.md(#.*)?$/i);

  if (match) {
    return `/docs/${match[1]}${match[2] ?? ""}`;
  }

  return href;
}

/** Parses inline Markdown formatting (code spans, links, autolinks, bold, italic). */
export function parseInline(input: string): InlineNode[] {
  const nodes: InlineNode[] = [];
  let cursor = 0;

  /** Appends plain text, merging adjacent text runs for cleaner output. */
  const pushText = (value: string) => {
    if (!value) {
      return;
    }

    const previous = nodes[nodes.length - 1];

    if (previous && previous.type === "text") {
      previous.value += value;
    } else {
      nodes.push({ type: "text", value });
    }
  };

  while (cursor < input.length) {
    // Handle backslash escapes such as `\<bot\>`.
    if (input[cursor] === "\\" && cursor + 1 < input.length) {
      pushText(input[cursor + 1]!);
      cursor += 2;

      continue;
    }

    // Handle inline code spans.
    if (input[cursor] === "`") {
      const end = input.indexOf("`", cursor + 1);

      if (end !== -1) {
        nodes.push({ type: "code", value: input.slice(cursor + 1, end) });
        cursor = end + 1;

        continue;
      }
    }

    // Handle angle-bracket autolinks such as `<https://login.tailscale.com/admin/dns>`.
    if (input[cursor] === "<") {
      const autolink = input.slice(cursor).match(/^<(https?:\/\/[^>\s]+)>/);

      if (autolink) {
        const url = autolink[1]!;
        nodes.push({ type: "link", href: url, children: [{ type: "text", value: url }] });
        cursor += autolink[0].length;

        continue;
      }
    }

    // Handle Markdown links `[label](href)`.
    if (input[cursor] === "[") {
      const closeBracket = findMatchingBracket(input, cursor);

      if (closeBracket !== -1 && input[closeBracket + 1] === "(") {
        const closeParen = input.indexOf(")", closeBracket + 2);

        if (closeParen !== -1) {
          const label = input.slice(cursor + 1, closeBracket);
          const rawHref = input.slice(closeBracket + 2, closeParen).trim();
          nodes.push({
            type: "link",
            href: rewriteDocHref(rawHref),
            children: parseInline(label),
          });
          cursor = closeParen + 1;

          continue;
        }
      }
    }

    // Handle bold `**text**`.
    if (input.startsWith("**", cursor)) {
      const end = input.indexOf("**", cursor + 2);

      if (end !== -1) {
        nodes.push({ type: "strong", children: parseInline(input.slice(cursor + 2, end)) });
        cursor = end + 2;

        continue;
      }
    }

    // Handle italic `*text*` (not followed by space).
    if (input[cursor] === "*" && input[cursor + 1] && input[cursor + 1] !== " ") {
      const end = input.indexOf("*", cursor + 1);

      if (end !== -1 && input[end - 1] !== " ") {
        nodes.push({ type: "em", children: parseInline(input.slice(cursor + 1, end)) });
        cursor = end + 1;

        continue;
      }
    }

    pushText(input[cursor]!);
    cursor += 1;
  }

  return nodes;
}

/** Finds the closing `]` matching an opening `[`, respecting nested brackets and backticks. */
function findMatchingBracket(input: string, openIndex: number): number {
  let depth = 0;
  let inCode = false;

  for (let i = openIndex; i < input.length; i += 1) {
    const ch = input[i];

    if (ch === "`") {
      inCode = !inCode;

      continue;
    }

    if (inCode) {
      continue;
    }

    if (ch === "[") {
      depth += 1;
    } else if (ch === "]") {
      depth -= 1;

      if (depth === 0) {
        return i;
      }
    }
  }

  return -1;
}

/** Splits a GFM table row into trimmed cells, ignoring escaped pipes. */
function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  const cells: string[] = [];
  let current = "";
  let inCode = false;

  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i]!;

    if (ch === "`") {
      inCode = !inCode;
      current += ch;

      continue;
    }

    if (ch === "|" && !inCode) {
      cells.push(current.trim());
      current = "";

      continue;
    }

    current += ch;
  }

  cells.push(current.trim());

  return cells;
}

/** Checks whether a line is a GFM table separator row such as `| --- | --- |`. */
function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();

  if (!trimmed.includes("-")) {
    return false;
  }

  return /^\|?(\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?$/.test(trimmed);
}

/** Checks whether a line starts a new block-level element. */
function isBlockStart(line: string, nextLine?: string): boolean {
  const trimmed = line.trim();

  if (!trimmed) {
    return true;
  }

  if (/^#{1,4}\s+/.test(trimmed)) {
    return true;
  }

  if (trimmed.startsWith("```")) {
    return true;
  }

  if (/^>\s?/.test(trimmed)) {
    return true;
  }

  if (/^<picture\b/i.test(trimmed)) {
    return true;
  }

  if (/^(-{3,}|\*{3,})$/.test(trimmed)) {
    return true;
  }

  if (/^([-*]|\d+\.)\s+/.test(trimmed)) {
    return true;
  }

  if (trimmed.startsWith("|") && nextLine && isTableSeparator(nextLine)) {
    return true;
  }

  return false;
}

/** Extracts `<source>` and `<img>` attributes from a `<picture>...</picture>` HTML block. */
function parsePictureBlock(html: string): MarkdownBlock | null {
  const darkMatch = html.match(/<source[^>]*srcset="([^"]+)"[^>]*>/i);
  const imgMatch = html.match(/<img[^>]*>/i);

  if (!imgMatch) {
    return null;
  }

  const imgTag = imgMatch[0];
  const srcMatch = imgTag.match(/src="([^"]+)"/i);
  const altMatch = imgTag.match(/alt="([^"]*)"/i);
  const widthMatch = imgTag.match(/width="([^"]+)"/i);

  if (!srcMatch) {
    return null;
  }

  return {
    type: "picture",
    lightSrc: srcMatch[1]!,
    darkSrc: darkMatch?.[1],
    alt: altMatch?.[1] ?? "",
    width: widthMatch?.[1],
  };
}

/** Removes up to `amount` leading spaces from a line so indented list content parses normally. */
function dedent(line: string, amount: number): string {
  let removed = 0;

  while (removed < amount && line[removed] === " ") {
    removed += 1;
  }

  return line.slice(removed);
}

/** Parses lines into structured Markdown blocks while collecting heading anchors. */
function parseBlocks(
  lines: string[],
  slugCounts: Map<string, number>,
  headings: MarkdownHeading[],
): MarkdownBlock[] {
  const blocks: MarkdownBlock[] = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index]!;
    const trimmed = line.trim();

    if (!trimmed) {
      index += 1;

      continue;
    }

    // Horizontal rule.
    if (/^(-{3,}|\*{3,})$/.test(trimmed)) {
      blocks.push({ type: "hr" });
      index += 1;

      continue;
    }

    // Headings (`#` through `####`).
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);

    if (headingMatch) {
      const level = headingMatch[1]!.length as 1 | 2 | 3 | 4;
      const rawText = headingMatch[2]!.trim();
      const label = plainText(rawText);
      const baseSlug = headingSlug(rawText);
      const seen = slugCounts.get(baseSlug) ?? 0;
      slugCounts.set(baseSlug, seen + 1);
      const id = seen === 0 ? baseSlug : `${baseSlug}-${seen}`;

      if (level === 2 || level === 3) {
        headings.push({ level, id, text: label });
      }

      blocks.push({
        type: "heading",
        level,
        id,
        text: label,
        children: parseInline(rawText),
      });
      index += 1;

      continue;
    }

    // Fenced code blocks.
    const fenceMatch = trimmed.match(/^```([\w-]*)\s*$/);

    if (fenceMatch) {
      const language = fenceMatch[1] ?? "";
      const codeLines: string[] = [];
      index += 1;

      while (index < lines.length && !/^```\s*$/.test(lines[index]!.trim())) {
        codeLines.push(lines[index]!);
        index += 1;
      }

      // Skip the closing fence if present.
      if (index < lines.length) {
        index += 1;
      }

      blocks.push({ type: "code", language, value: codeLines.join("\n") });

      continue;
    }

    // `<picture>` blocks for light/dark theme screenshots.
    if (/^<picture\b/i.test(trimmed)) {
      const htmlLines: string[] = [trimmed];
      index += 1;

      while (index < lines.length && !/<\/picture>/i.test(htmlLines[htmlLines.length - 1]!)) {
        htmlLines.push(lines[index]!);
        index += 1;
      }

      const picture = parsePictureBlock(htmlLines.join("\n"));

      if (picture) {
        blocks.push(picture);
      }

      continue;
    }

    // Blockquotes and GitHub-style `[!NOTE]` / `[!TIP]` callouts.
    if (/^>\s?/.test(trimmed)) {
      const quoteLines: string[] = [];

      while (index < lines.length && /^>\s?/.test(lines[index]!.trim())) {
        quoteLines.push(lines[index]!.trim().replace(/^>\s?/, ""));
        index += 1;
      }

      const calloutMatch = quoteLines[0]?.match(/^\[!(NOTE|TIP|IMPORTANT|WARNING)\]$/i);

      if (calloutMatch) {
        const kind = calloutMatch[1]!.toLowerCase() as "note" | "tip" | "important" | "warning";
        blocks.push({
          type: "callout",
          kind,
          blocks: parseBlocks(quoteLines.slice(1), slugCounts, headings),
        });
      } else {
        blocks.push({
          type: "blockquote",
          blocks: parseBlocks(quoteLines, slugCounts, headings),
        });
      }

      continue;
    }

    // GFM tables.
    if (
      trimmed.startsWith("|") &&
      index + 1 < lines.length &&
      isTableSeparator(lines[index + 1]!)
    ) {
      const headers = splitTableRow(line).map((cell) => parseInline(cell));
      const rows: InlineNode[][][] = [];
      index += 2;

      while (index < lines.length && lines[index]!.trim().startsWith("|")) {
        rows.push(splitTableRow(lines[index]!).map((cell) => parseInline(cell)));
        index += 1;
      }

      blocks.push({ type: "table", headers, rows });

      continue;
    }

    // Unordered and ordered lists, including nested lists, continuation paragraphs, and fenced blocks.
    const listMatch = line.match(/^(\s*)([-*]|\d+\.)\s+(.*)$/);

    if (listMatch) {
      const baseIndent = listMatch[1]!.length;
      const ordered = /^\d+\.$/.test(listMatch[2]!);
      const itemPattern = ordered ? /^(\s*)(\d+\.)\s+(.*)$/ : /^(\s*)([-*])\s+(.*)$/;
      const items: MarkdownBlock[][] = [];

      while (index < lines.length) {
        const current = lines[index]!;
        const match = current.match(itemPattern);

        if (!match || match[1]!.length !== baseIndent) {
          break;
        }

        const contentIndent = match[1]!.length + match[2]!.length + 1;
        const itemLines: string[] = [match[3]!];
        index += 1;

        while (index < lines.length) {
          const next = lines[index]!;

          if (!next.trim()) {
            // Keep blank lines inside a list item only when followed by indented content belonging to it.
            let lookahead = index + 1;

            while (lookahead < lines.length && !lines[lookahead]!.trim()) {
              lookahead += 1;
            }

            if (lookahead < lines.length) {
              const upcoming = lines[lookahead]!;
              const upcomingIndent = upcoming.length - upcoming.trimStart().length;
              const isSiblingItem = itemPattern.test(upcoming) && upcomingIndent === baseIndent;

              if (
                !isSiblingItem &&
                (upcomingIndent > baseIndent || /^<picture\b/i.test(upcoming.trim()))
              ) {
                itemLines.push("");
                index += 1;

                continue;
              }
            }

            index += 1;
            break;
          }

          const nextIndent = next.length - next.trimStart().length;

          if (itemPattern.test(next) && nextIndent === baseIndent) {
            break;
          }

          if (nextIndent > baseIndent) {
            itemLines.push(dedent(next, Math.min(contentIndent, nextIndent)));
            index += 1;

            continue;
          }

          // Allow a `<picture>` block sitting between two sibling items without breaking the list.
          if (/^<picture\b/i.test(next.trim())) {
            itemLines.push(next.trim());
            index += 1;

            while (index < lines.length && !/<\/picture>/i.test(itemLines[itemLines.length - 1]!)) {
              itemLines.push(lines[index]!.trim());
              index += 1;
            }

            continue;
          }

          break;
        }

        items.push(parseBlocks(itemLines, slugCounts, headings));
      }

      blocks.push({ type: "list", ordered, items });

      continue;
    }

    // Paragraph: collect contiguous non-block lines.
    const paragraphLines: string[] = [trimmed];
    index += 1;

    while (index < lines.length && !isBlockStart(lines[index]!, lines[index + 1])) {
      paragraphLines.push(lines[index]!.trim());
      index += 1;
    }

    blocks.push({ type: "paragraph", children: parseInline(paragraphLines.join(" ")) });
  }

  return blocks;
}

/** Parses a full Markdown document, stripping its leading H1 into `title`. */
export function parseMarkdown(source: string): ParsedMarkdown {
  const normalized = source.replace(/\r\n/g, "\n");
  const lines = normalized.split("\n");
  const slugCounts = new Map<string, number>();
  const headings: MarkdownHeading[] = [];
  const blocks = parseBlocks(lines, slugCounts, headings);

  let title = "";

  if (blocks[0]?.type === "heading" && blocks[0].level === 1) {
    title = blocks[0].text;
    blocks.shift();
  }

  return { title, blocks, headings };
}
