import { expect, test } from "bun:test";

import { formatAge } from "./time.ts";

test("formats the age of a comment in its largest unit", () => {
  const now = Date.UTC(2026, 11, 6, 12);

  expect(
    [30_000, 20 * 60_000, 2 * 3_600_000, 3 * 86_400_000, 15 * 86_400_000].map((age) =>
      formatAge(now - age, now),
    ),
  ).toEqual(["now", "20m", "2h", "3d", "2w"]);
});
