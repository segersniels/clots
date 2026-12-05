import type { BotSummary } from "@clots/contracts";

/** The thread search starts from this many characters. */
export const THREAD_QUERY_MIN = 2;

/** The thread search shows at most this many lines. */
export const THREAD_HITS = 4;

/** How long the thread search waits for the typing to pause. */
export const THREAD_SEARCH_DELAY_MS = 150;

/** How far into a line a match may start before the line loses its beginning. */
const LINE_LEAD = 36;

/** How many characters before the match a cut line keeps. */
const LINE_CONTEXT = 24;

/** Puts the bots in the order of their last message, which the search and the shortcuts share. */
export const byRecent = (bots: ReadonlyArray<BotSummary>) =>
  // Hermes has no `toSorted`.
  [...bots].sort((a, b) => (b.lastMessageAt ?? 0) - (a.lastMessageAt ?? 0));

/** Picks the line of a message that holds the match, as plain text, and cuts its start so the match stays in view. */
export const matchLine = (text: string, term: string) => {
  const lines = text.split("\n");
  const line = (lines.find((candidate) => candidate.toLowerCase().includes(term)) ?? lines[0] ?? "")
    .replaceAll(/[#*_`>]+/g, "")
    .replaceAll(/\s+/g, " ")
    .trim();
  const start = line.toLowerCase().indexOf(term);

  if (start <= LINE_LEAD) {
    return line;
  }

  return `…${line.slice(start - LINE_CONTEXT)}`;
};
