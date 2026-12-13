/**
 * Holds the text and surface styles that every page shares, so that a new page looks like the
 * landing page. Surfaces are filled and have no border. The attention color is only for focus.
 */

/** Styles the heading of a landing page section. */
export const SECTION_HEADING =
  "text-[40px] leading-[1.05] font-semibold tracking-[-0.025em] text-balance";

/** Styles the biggest heading below the hero: the title of a page, and the intro and final section of the landing page. */
export const BIG_HEADING =
  "text-[clamp(36px,5vw,56px)] leading-[1.02] font-semibold tracking-[-0.03em] text-balance";

/** Styles the heading of a section on a page other than the landing page, where the column is narrower. */
export const SUB_HEADING =
  "text-[28px] leading-[1.15] font-semibold tracking-[-0.02em] text-balance";

/** Styles the title of a card. */
export const CARD_TITLE = "text-lg leading-[1.3] font-semibold tracking-[-0.01em]";

/** Styles the text of a card or row. */
export const BODY = "mt-1.5 text-base leading-normal text-pretty text-muted-foreground";

/** Styles the text under a centered heading. */
export const CENTERED_SUB = "mx-auto mt-5 max-w-[36rem] text-lg text-pretty text-muted-foreground";

/** Styles the text under the title of a page. */
export const LEAD = "mt-4 max-w-[42rem] text-lg leading-normal text-pretty text-muted-foreground";

/** Styles the small line above the title of a page. */
export const EYEBROW = "text-sm text-muted-foreground";

/** Shows keyboard focus the same way on every link and card. */
export const FOCUS_RING =
  "focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-attention";

/** Styles a card. */
export const CARD = "rounded-3xl bg-muted/60 p-7";

/** Styles a card that is a link. */
export const LINK_CARD = `${CARD} block transition-colors hover:bg-muted/90 ${FOCUS_RING}`;

/** Styles a link that stands alone, with an arrow icon after its text. */
export const ARROW_LINK = `inline-flex items-center gap-1.5 rounded-full text-[15px] text-muted-foreground transition-colors hover:text-foreground ${FOCUS_RING}`;

/** Styles a link inside a sentence. */
export const TEXT_LINK = `rounded-sm font-medium text-foreground underline decoration-muted-foreground/40 underline-offset-4 transition-colors hover:decoration-foreground ${FOCUS_RING}`;
