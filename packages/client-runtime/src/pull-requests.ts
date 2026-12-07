import type { PullRequestRef } from "@clots/contracts";

/** Matches a link to a pull request on GitHub, such as `https://github.com/segersniels/clots/pull/12`. */
const PULL_REQUEST_LINK = /https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)/g;

/** Finds the pull requests that a message links to, each once, in the order of the message. */
export const pullRequestsIn = (text: string): ReadonlyArray<PullRequestRef> => {
  const seen = new Set<string>();
  const refs: PullRequestRef[] = [];

  for (const [link, owner, repo, number] of text.matchAll(PULL_REQUEST_LINK)) {
    if (seen.has(link)) {
      continue;
    }

    seen.add(link);
    refs.push({ owner: owner!, repo: repo!, number: Number(number) });
  }

  return refs;
};

/** Matches a link to the pull request itself, not to a comment, a file or a commit in it. */
const PULL_REQUEST_PAGE = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+\/?$/;

/** Checks whether a link opens the pull request itself, so that a link to one of its comments still opens on GitHub. */
export const isPullRequestPage = (link: string) => PULL_REQUEST_PAGE.test(link);

/** A chip that the composer puts in a message: a pull request, or lines of one of its files. */
export type PullRequestChip =
  | { readonly kind: "pull"; readonly ref: PullRequestRef; readonly label: string }
  | {
      readonly kind: "lines";
      readonly ref: PullRequestRef;
      readonly path: string;
      readonly label: string;
    };

/** Matches a link to lines of a file in a pull request, such as `.../pull/12/files#diff-<sha>R30-R31`. */
const LINES_LINK =
  /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)\/files#diff-[0-9a-f]{64}[LR]\d+(?:-[LR]\d+)?$/;

/** Matches the text of a lines chip: the number, the path and the lines, such as `#12 src/a.ts:30-31`. */
const LINES_TEXT = /^#(\d+) (\S+):(\d+(?:-\d+)?)$/;

/**
 * Reads a markdown link as a chip when the composer wrote it: `[#12](pull URL)` for a pull request,
 * or `[#12 path:30-31](lines URL)` for lines. Claude reads the link, the chip shows the file name.
 */
export const pullRequestChipOf = (text: string, href: string): PullRequestChip | null => {
  const [ref] = pullRequestsIn(href);
  if (ref === undefined) {
    return null;
  }

  if (isPullRequestPage(href) && text === `#${ref.number}`) {
    return { kind: "pull", ref, label: text };
  }

  const lines = LINES_TEXT.exec(text);
  if (!LINES_LINK.test(href) || lines === null || Number(lines[1]) !== ref.number) {
    return null;
  }

  const path = lines[2]!;

  return { kind: "lines", ref, path, label: `#${ref.number} ${path.split("/").pop()}:${lines[3]}` };
};

/** Matches a markdown link that can be a chip. `pullRequestChipOf` decides. */
export const CHIP_LINK = /\[(#\d+(?: \S+:\d+(?:-\d+)?)?)\]\((https:\/\/github\.com\/[^)\s]+)\)/g;

/**
 * Matches the path of a test or eval file, which Hide tests leaves out of the files and the totals:
 * `a.test.ts`, `a.eval.ts`, `a_test.go`, `test_a.py`, or a file in `test/`, `evals/`, `__tests__/` or
 * `__snapshots__/`.
 */
const TEST_FILE =
  /\.(?:test|spec|eval)\.|_(?:test|spec)\.\w+$|(?:^|\/)test_[^/]*\.py$|(?:^|\/)(?:__tests__|__snapshots__|test|evals?)\//;

export const isTestFile = (path: string) => TEST_FILE.test(path);

/** One row of a unified diff. A hunk row holds its `@@` header and no line numbers. */
export interface PatchRow {
  readonly kind: "hunk" | "add" | "del" | "context";
  readonly oldLine: number | null;
  readonly newLine: number | null;
  readonly text: string;
}

/** Matches a hunk header, such as `@@ -50,94 +63,105 @@ export function Tasks() {`. */
const HUNK_HEADER = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

/** Splits the patch of a file into rows with old and new line numbers, without the `+`, `-` or space mark. */
export const parsePatch = (patch: string): ReadonlyArray<PatchRow> => {
  const rows: PatchRow[] = [];
  let oldLine = 0;
  let newLine = 0;

  for (const line of patch.split("\n")) {
    const hunk = HUNK_HEADER.exec(line);

    if (hunk !== null) {
      oldLine = Number(hunk[1]);
      newLine = Number(hunk[2]);
      rows.push({ kind: "hunk", oldLine: null, newLine: null, text: line });
    } else if (line.startsWith("+")) {
      rows.push({ kind: "add", oldLine: null, newLine: newLine++, text: line.slice(1) });
    } else if (line.startsWith("-")) {
      rows.push({ kind: "del", oldLine: oldLine++, newLine: null, text: line.slice(1) });
    } else if (line.startsWith(" ")) {
      rows.push({ kind: "context", oldLine: oldLine++, newLine: newLine++, text: line.slice(1) });
    }
    // "\ No newline at end of file" and a trailing empty line are not rows.
  }

  return rows;
};

/** File extensions that `loadTokenizer` does not know by themselves. */
const EXTENSION_LANGUAGES: Record<string, string> = {
  cjs: "javascript",
  cts: "typescript",
  mjs: "javascript",
  mts: "typescript",
};

/**
 * Names the language of a file for `loadTokenizer`, from its extension. `loadTokenizer` returns
 * null for a language that it does not list, so such a file stays plain text.
 */
export const languageOfPath = (path: string) => {
  const name = path.split("/").pop() ?? "";
  const extension = name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";

  return EXTENSION_LANGUAGES[extension] ?? extension;
};

/**
 * Colors the code of each diff row, in row order, with `null` for a hunk row. The old side and the
 * new side each run as one stream across the hunks, so a comment or a string that spans lines keeps
 * its color. A deleted line takes its color from the old side, and an added or unchanged line from
 * the new side, as t3code does. `tokenizeLines` turns code into one item per line, such as tokens.
 */
export const tokenizePatchRows = <Line>(
  rows: ReadonlyArray<PatchRow>,
  tokenizeLines: (code: string) => ReadonlyArray<Line>,
): ReadonlyArray<Line | null> => {
  const sideCode = (kinds: ReadonlyArray<PatchRow["kind"]>) =>
    rows
      .filter((row) => kinds.includes(row.kind))
      .map((row) => row.text)
      .join("\n");
  const oldLines = tokenizeLines(sideCode(["context", "del"]));
  const newLines = tokenizeLines(sideCode(["context", "add"]));
  let oldIndex = 0;
  let newIndex = 0;

  return rows.map((row) => {
    if (row.kind === "hunk") {
      return null;
    }

    if (row.kind === "del") {
      return oldLines[oldIndex++]!;
    }

    // An unchanged line is on both sides, so both streams move on.
    if (row.kind === "context") {
      oldIndex += 1;
    }

    return newLines[newIndex++]!;
  });
};
