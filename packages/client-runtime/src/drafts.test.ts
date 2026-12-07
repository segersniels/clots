import { expect, test } from "bun:test";

import { describeDraft } from "./drafts.ts";

test("describes a draft by its text and files, with each link shown by its text and a chip as it shows", () => {
  expect(describeDraft({ text: " check this ", fileCount: 0 })).toBe("check this");
  expect(describeDraft({ text: "", fileCount: 2 })).toBe("2 files");
  expect(
    describeDraft({
      text: `[#12](https://github.com/a/b/pull/12) why? [#12 src/a.ts:3](https://github.com/a/b/pull/12/files#diff-${"0".repeat(64)}R3)`,
      fileCount: 1,
    }),
  ).toBe("#12 why? #12 a.ts:3 · 1 file");
});
