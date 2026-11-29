import { loadTokenizer } from "@clots/client-runtime";
import { useEffect, useState } from "react";

type Tokenizer = NonNullable<Awaited<ReturnType<typeof loadTokenizer>>>;

/** The tokens of one line of code, each with its light and its dark color. */
export type TokenLine = ReturnType<Tokenizer["tokenize"]>["lines"][number];

/**
 * Colors the lines of a block of code with the highlighter of the web client. Gives nothing while
 * the language loads, and for a language that is not listed. The code then shows plain.
 */
export function useHighlightedCode(code: string, language: string) {
  const [lines, setLines] = useState<ReadonlyArray<TokenLine>>();

  useEffect(() => {
    let cancelled = false;

    loadTokenizer(language)
      .then((tokenizer) => {
        if (!cancelled && tokenizer !== null) {
          setLines(tokenizer.tokenize(code).lines);
        }
      })
      // A language that does not load leaves the code plain.
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [code, language]);

  return lines;
}
