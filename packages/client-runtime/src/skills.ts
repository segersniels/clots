/** Claude Code takes skill names of up to 64 characters. */
export const MAX_SKILL_NAME = 64;

/** Turns typed text into a skill name while the operator types: lowercase, and a hyphen for any other character. */
export const slugWhileTyping = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .slice(0, MAX_SKILL_NAME);

/** Finishes a typed skill name: one hyphen between words, and none at the ends. */
export const finishSkillName = (name: string) => name.replace(/-+/g, "-").replace(/^-|-$/g, "");

/**
 * Tells the operator why the server did not save a skill. The text for a deleted skill is not
 * here, because it names the control that closes the form, and each client has its own.
 */
export const SKILL_SAVE_FAILURES = {
  name: "Use lowercase letters, digits and hyphens for the name.",
  taken: "This bot already has a skill with this name.",
} as const;

/** Reads the reason of a failed save and gives the text for the operator. `missing` is the client's text for a deleted skill. */
export const skillSaveFailureOf = (error: unknown, missing: string) => {
  const failures = { ...SKILL_SAVE_FAILURES, missing };
  const known =
    typeof error === "object" &&
    error !== null &&
    "reason" in error &&
    typeof error.reason === "string" &&
    error.reason in failures;

  if (!known) {
    return "The skill could not be saved.";
  }

  return failures[error.reason as keyof typeof failures];
};
