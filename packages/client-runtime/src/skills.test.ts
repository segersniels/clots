import { expect, test } from "bun:test";

import { finishSkillName, MAX_SKILL_NAME, skillSaveFailureOf, slugWhileTyping } from "./skills.ts";

test("typing keeps a hyphen at the end, so the operator can type the next word", () => {
  expect(slugWhileTyping("Review PRs")).toBe("review-prs");
  expect(slugWhileTyping("review ")).toBe("review-");
  expect(slugWhileTyping("a -- b")).toBe("a----b");
  expect(slugWhileTyping("a".repeat(MAX_SKILL_NAME + 5))).toHaveLength(MAX_SKILL_NAME);
});

test("a finished name has one hyphen between words and none at the ends", () => {
  expect(finishSkillName("-review---prs-")).toBe("review-prs");
  expect(finishSkillName("---")).toBe("");
});

test("a failed save shows the text of its reason, with the client's text for a deleted skill", () => {
  expect(skillSaveFailureOf({ reason: "taken" }, "Gone.")).toBe(
    "This bot already has a skill with this name.",
  );
  expect(skillSaveFailureOf({ reason: "missing" }, "Gone.")).toBe("Gone.");
  expect(skillSaveFailureOf({ reason: "other" }, "Gone.")).toBe("The skill could not be saved.");
  expect(skillSaveFailureOf(new Error("offline"), "Gone.")).toBe("The skill could not be saved.");
});
