import { expect, test } from "bun:test";

import { formatAge, formatAgo } from "./time.ts";

test("formats the age of a comment in its largest unit", () => {
  const now = Date.UTC(2026, 11, 6, 12);

  expect(
    [30_000, 20 * 60_000, 2 * 3_600_000, 3 * 86_400_000, 15 * 86_400_000].map((age) =>
      formatAge(now - age, now),
    ),
  ).toEqual(["now", "20m", "2h", "3d", "2w"]);
});

test("formats how long ago something happened, also without Intl.RelativeTimeFormat as in Hermes", () => {
  const now = Date.UTC(2026, 11, 6, 12);
  const { RelativeTimeFormat } = Intl;
  Reflect.deleteProperty(Intl, "RelativeTimeFormat");

  try {
    expect(
      [30_000, 60_000, 2 * 3_600_000, 86_400_000, 3 * 86_400_000, 15 * 86_400_000].map((age) =>
        formatAgo(now - age, now),
      ),
    ).toEqual([
      "just now",
      "1 minute ago",
      "2 hours ago",
      "yesterday",
      "3 days ago",
      "2 weeks ago",
    ]);
  } finally {
    Object.assign(Intl, { RelativeTimeFormat });
  }
});
