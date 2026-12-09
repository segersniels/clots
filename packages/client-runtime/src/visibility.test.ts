import { expect, test } from "bun:test";

import { makeVisibilityResubscriber, RESUBSCRIBE_AFTER_HIDDEN_MS } from "./visibility.ts";

test("makeVisibilityResubscriber reports hidden duration and keeps the earliest hide time", () => {
  let now = 1_000;
  const seen: Array<number> = [];
  const visibility = makeVisibilityResubscriber({
    onVisible: (hiddenMs) => seen.push(hiddenMs),
    now: () => now,
  });

  // Visible without a prior hide reports 0 ms.
  expect(visibility.onVisible()).toBe(0);

  // Brief switch (< 30s) reports the elapsed duration.
  visibility.onHidden();
  now += 5_000;
  expect(visibility.onVisible()).toBe(5_000);

  // Repeated hide events (such as iOS inactive -> background) keep the first timestamp.
  visibility.onHidden();
  now += 10_000;
  visibility.onHidden();
  now += RESUBSCRIBE_AFTER_HIDDEN_MS;
  expect(visibility.onVisible()).toBe(10_000 + RESUBSCRIBE_AFTER_HIDDEN_MS);

  expect(seen).toEqual([0, 5_000, 10_000 + RESUBSCRIBE_AFTER_HIDDEN_MS]);
});
