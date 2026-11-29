import { loadTokenizer, type GrammarState } from "@clots/client-runtime";
import type { CSSProperties } from "react";

/**
 * Loads a language and returns a highlighter for it, or null for a language
 * that is not listed.
 */
export async function loadHighlighter(language: string) {
  const tokenizer = await loadTokenizer(language);

  if (!tokenizer) {
    return null;
  }

  return {
    /**
     * Returns one React node per line, and the grammar state after the last
     * line. Pass that state back to continue where the code left off.
     */
    highlight(code: string, state?: GrammarState) {
      const tokens = tokenizer.tokenize(code, state);

      return {
        lines: tokens.lines.map((line) =>
          line.map((token, index) => (
            <span
              key={index}
              style={token.htmlStyle as CSSProperties}
              className="text-(--shiki-light) dark:text-(--shiki-dark)"
            >
              {token.content}
            </span>
          )),
        ),
        state: tokens.state,
      };
    },
  };
}
