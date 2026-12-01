import { loadTokenizer } from "@clots/client-runtime";
import { useSyncExternalStore } from "react";

type Tokenizer = NonNullable<Awaited<ReturnType<typeof loadTokenizer>>>;

/** The tokens of one line of code, each with its light and its dark color. */
export type TokenLine = ReturnType<Tokenizer["tokenize"]>["lines"][number];

/** The tokenizers that finished loading, by language, so every code block of a language shares one. */
const loadedTokenizers = new Map<string, Tokenizer | null>();

/**
 * Colors the lines of a block of code with the highlighter of the web client. Gives nothing while
 * the language loads, and for a language that is not listed. The code then shows plain.
 */
export function useHighlightedCode(code: string, language: string) {
  const subscribe = (onLoaded: () => void) => {
    let cancelled = false;

    if (!loadedTokenizers.has(language)) {
      loadTokenizer(language)
        .then((loaded) => {
          loadedTokenizers.set(language, loaded);

          if (!cancelled) {
            onLoaded();
          }
        })
        // A language that does not load leaves the code plain.
        .catch(() => {});
    }

    return () => {
      cancelled = true;
    };
  };

  const tokenizer = useSyncExternalStore(subscribe, () => loadedTokenizers.get(language) ?? null);

  return tokenizer?.tokenize(code).lines;
}
