import type { Account, UsageWindow } from "@clots/contracts";

/** The percentage from which a limit shows in amber. */
export const NEAR_LIMIT = 80;

/** How close a usage window is to its limit. Each client gives a level its own colors. */
export type UsageLevel = "normal" | "near" | "critical";

/** Tells how close a window is to its limit. Claude marks a critical one itself. */
export const levelOf = (window: UsageWindow | undefined): UsageLevel => {
  if (window?.critical) {
    return "critical";
  }

  if ((window?.percent ?? 0) >= NEAR_LIMIT) {
    return "near";
  }

  return "normal";
};

/** Names a window, such as "Fable this week". */
export const meterLabel = (window: UsageWindow) => {
  if (window.kind === "session") {
    return "Session";
  }

  if (window.kind === "model") {
    return `${window.model} this week`;
  }

  return "This week";
};

/**
 * Picks the weekly window, which the usage ring shows as the Claude desktop app does. Without one,
 * it picks the window that is closest to its limit.
 */
export const weeklyOf = (usage: ReadonlyArray<UsageWindow> | null | undefined) =>
  usage?.find((window) => window.kind === "weekly") ??
  usage?.reduce<UsageWindow | undefined>(
    (highest, window) =>
      highest === undefined || window.percent > highest.percent ? window : highest,
    undefined,
  );

/** Takes the initials of a name ("Ada Lovelace" gives "AL"), or the first letter of the email without a name. */
export const initialsOf = (account: Account | undefined) => {
  const words = account?.name?.split(/\s+/) ?? [];

  if (words.length > 1) {
    return `${words[0]!.charAt(0)}${words.at(-1)!.charAt(0)}`;
  }

  return (words[0] ?? account?.email ?? "").charAt(0);
};
