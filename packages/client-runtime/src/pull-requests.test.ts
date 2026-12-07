import { expect, test } from "bun:test";

import {
  isPullRequestPage,
  isTestFile,
  pullRequestChipOf,
  languageOfPath,
  parsePatch,
  pullRequestsIn,
  tokenizePatchRows,
} from "./pull-requests.ts";

test("finds each linked pull request once, in order", () => {
  expect(
    pullRequestsIn(
      "See https://github.com/a/b.c/pull/12, then https://github.com/x/y/pull/3/files and https://github.com/a/b.c/pull/12 again. Not https://github.com/a/b/issues/4.",
    ),
  ).toEqual([
    { owner: "a", repo: "b.c", number: 12 },
    { owner: "x", repo: "y", number: 3 },
  ]);
});

test("opens only links to the pull request itself in the review window", () => {
  expect(
    ["https://github.com/a/b.c/pull/12", "https://github.com/a/b/pull/12/"].map(isPullRequestPage),
  ).toEqual([true, true]);
  expect(
    [
      "https://github.com/a/b/pull/12#issuecomment-1",
      "https://github.com/a/b/pull/12#discussion_r2",
      "https://github.com/a/b/pull/12/files#r3",
      "https://github.com/a/b/pull/12/commits/abc",
    ].map(isPullRequestPage),
  ).toEqual([false, false, false, false]);
});

test("names eval files and other languages' test files by the Hide tests rule", () => {
  expect(
    [
      "src/agent.eval.ts",
      "evals/summary.ts",
      "apps/server/eval/setup.ts",
      "internal/diff/diff_test.go",
      "tools/test_parse.py",
      "src/__snapshots__/a.snap",
    ].map(isTestFile),
  ).toEqual([true, true, true, true, true, true]);
  expect(
    ["src/evaluate.ts", "src/retrieval.ts", "latest_news.py", "src/test_utils.ts"].map(isTestFile),
  ).toEqual([false, false, false, false]);
});

test("names test files by the Hide tests rule", () => {
  expect(
    ["a/Thing.test.tsx", "b.spec.ts", "src/__tests__/x.ts", "test/setup.ts", "apps/test/a.go"].map(
      isTestFile,
    ),
  ).toEqual([true, true, true, true, true]);
  expect(["src/testing.ts", "latest/a.ts", "contest.ts", "src/tests/a.ts"].map(isTestFile)).toEqual(
    [false, false, false, false],
  );
});

test("numbers the rows of a patch from its hunk headers", () => {
  const patch = [
    "@@ -50,3 +63,3 @@ export function Tasks() {",
    " const a = 1;",
    "-const b = 2;",
    "+const b = 3;",
    "\\ No newline at end of file",
    "@@ -90 +93,2 @@",
    "+added",
    " end",
  ].join("\n");

  expect(parsePatch(patch)).toEqual([
    {
      kind: "hunk",
      oldLine: null,
      newLine: null,
      text: "@@ -50,3 +63,3 @@ export function Tasks() {",
    },
    { kind: "context", oldLine: 50, newLine: 63, text: "const a = 1;" },
    { kind: "del", oldLine: 51, newLine: null, text: "const b = 2;" },
    { kind: "add", oldLine: null, newLine: 64, text: "const b = 3;" },
    { kind: "hunk", oldLine: null, newLine: null, text: "@@ -90 +93,2 @@" },
    { kind: "add", oldLine: null, newLine: 93, text: "added" },
    { kind: "context", oldLine: 90, newLine: 94, text: "end" },
  ]);
});

test("colors the old and the new side each as one stream", () => {
  const rows = parsePatch(
    ["@@ -1,3 +1,3 @@", " a", "-b", "+B", " c", "@@ -9 +9 @@", "-d", "+D"].join("\n"),
  );
  /** Marks each line with its side and its index in that side's stream. */
  const tokenize = (side: string) => (code: string) =>
    code.split("\n").map((text, index) => `${side}${index}:${text}`);
  const calls: string[] = [];

  const lines = tokenizePatchRows(rows, (code) => {
    calls.push(code);

    return tokenize(calls.length === 1 ? "old" : "new")(code);
  });

  expect(calls).toEqual(["a\nb\nc\nd", "a\nB\nc\nD"]);
  expect(lines).toEqual([null, "new0:a", "old1:b", "new1:B", "new2:c", null, "old3:d", "new3:D"]);
});

test("names the language of a file from its extension", () => {
  expect(["a/b.tsx", "x.MJS", "Makefile", "c.json", "d.go"].map(languageOfPath)).toEqual([
    "tsx",
    "javascript",
    "",
    "json",
    "go",
  ]);
});

test("reads the links that the composer writes as pull request and lines chips", () => {
  const ref = { owner: "a", repo: "b", number: 12 };
  const sha = "0".repeat(64);
  expect(pullRequestChipOf("#12", "https://github.com/a/b/pull/12")).toEqual({
    kind: "pull",
    ref,
    label: "#12",
  });
  expect(
    pullRequestChipOf(
      "#12 src/app/Composer.tsx:30-31",
      `https://github.com/a/b/pull/12/files#diff-${sha}R30-R31`,
    ),
  ).toEqual({ kind: "lines", ref, path: "src/app/Composer.tsx", label: "#12 Composer.tsx:30-31" });
  // A link that a bot wrote with other text, or to another pull request, stays a link.
  expect(pullRequestChipOf("the PR", "https://github.com/a/b/pull/12")).toBeNull();
  expect(pullRequestChipOf("#13", "https://github.com/a/b/pull/12")).toBeNull();
  expect(pullRequestChipOf("#12 a.ts:3", "https://github.com/a/b/pull/12/files")).toBeNull();
});
