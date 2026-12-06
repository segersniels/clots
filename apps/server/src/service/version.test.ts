import { expect, test } from "bun:test";

import { isNewerVersion } from "@clots/contracts";

test("compares releases by their numbers", () => {
  expect(isNewerVersion("0.8.9", "0.8.8")).toBe(true);
  expect(isNewerVersion("0.10.0", "0.9.9")).toBe(true);
  expect(isNewerVersion("0.8.8", "0.8.8")).toBe(false);
  expect(isNewerVersion("0.8.7", "0.8.8")).toBe(false);
});

test("puts a preview after the release before it and before the release of its number", () => {
  expect(isNewerVersion("0.8.9-preview.2", "0.8.8")).toBe(true);
  expect(isNewerVersion("0.8.8", "0.8.9-preview.2")).toBe(false);
  expect(isNewerVersion("0.8.9", "0.8.9-preview.2")).toBe(true);
  expect(isNewerVersion("0.8.9-preview.2", "0.8.9")).toBe(false);
});

test("puts a later preview after an earlier one", () => {
  expect(isNewerVersion("0.8.9-preview.10", "0.8.9-preview.2")).toBe(true);
  expect(isNewerVersion("0.8.9-preview.2", "0.8.9-preview.2")).toBe(false);
  expect(isNewerVersion("0.8.9-preview.1", "0.8.9-preview.2")).toBe(false);
});
