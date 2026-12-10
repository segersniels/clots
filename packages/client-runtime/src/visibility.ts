/**
 * How long the page or app can stay hidden before returning restarts open streams even while the
 * WebSocket still reports connected. Short tab or app switches keep existing streams running.
 */
export const RESUBSCRIBE_AFTER_HIDDEN_MS = 30_000;

/**
 * Tracks how long the page or app stays hidden and reports that duration on return. Repeated hide
 * signals keep the first timestamp so intermediate transitions (such as iOS `inactive` -> `background`)
 * do not reset the hidden duration.
 */
export const makeVisibilityResubscriber = (options: {
  readonly onVisible: (hiddenMs: number) => void;
  readonly now?: () => number;
}) => {
  const now = options.now ?? Date.now;
  let hiddenAt: number | null = null;

  return {
    /** Notes that the page or app left the screen. */
    onHidden: () => {
      hiddenAt ??= now();
    },
    /** Notes that the page or app returned to the screen and invokes `onVisible` with the hidden duration. */
    onVisible: () => {
      const hiddenMs = hiddenAt === null ? 0 : Math.max(0, now() - hiddenAt);
      hiddenAt = null;
      options.onVisible(hiddenMs);

      return hiddenMs;
    },
  };
};
