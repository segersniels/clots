import { COLOR_HEX } from "@clots/character/traits";
import { formatReset } from "@clots/client-runtime";
import type { Account, UsageWindow } from "@clots/contracts";
import { View } from "react-native";
import { Text } from "@/components/ui/text";

/** The percentage from which a limit shows in amber. */
const NEAR_LIMIT = 80;

type Level = "normal" | "near" | "critical";

/** The text color of a level. Light mode needs a darker shade of the palette color to stay readable on white. */
const LEVEL_TEXT: Record<Level, string> = {
  normal: "text-muted-foreground",
  near: "text-[#b07610] dark:text-[#f5a524]",
  critical: "text-[#d63c3c] dark:text-[#ef4444]",
};

/** The bar color of a level, from the character palette. A normal level uses the theme's own color. */
export const LEVEL_COLOR: Record<Level, string | undefined> = {
  normal: undefined,
  near: COLOR_HEX.amber,
  critical: COLOR_HEX.red,
};

/** Tells how close a window is to its limit. Claude marks a critical one itself. */
export const levelOf = (window: UsageWindow | undefined): Level => {
  if (window?.critical) {
    return "critical";
  }

  if ((window?.percent ?? 0) >= NEAR_LIMIT) {
    return "near";
  }

  return "normal";
};

/** Names a window, such as "Fable this week". */
const meterLabel = (window: UsageWindow) => {
  if (window.kind === "session") {
    return "Session";
  }

  if (window.kind === "model") {
    return `${window.model} this week`;
  }

  return "This week";
};

/** Picks the window that is closest to its limit. */
export const highestOf = (usage: ReadonlyArray<UsageWindow>) =>
  usage.reduce<UsageWindow | undefined>(
    (highest, window) =>
      highest === undefined || window.percent > highest.percent ? window : highest,
    undefined,
  );

/** Shows one usage limit: its name and percentage, a bar, and when it resets. */
function UsageMeter({ window }: { window: UsageWindow }) {
  const level = levelOf(window);
  const color = LEVEL_COLOR[level];

  return (
    <View className="gap-1">
      <View className="flex-row items-baseline justify-between gap-3">
        <Text numberOfLines={1} className="shrink text-sm text-muted-foreground">
          {meterLabel(window)}
        </Text>
        <Text className={`text-sm tabular-nums ${LEVEL_TEXT[level]}`}>
          {Math.round(window.percent)}%
        </Text>
      </View>
      <View className="h-[3px] overflow-hidden rounded-full bg-muted">
        <View
          className={`h-full rounded-full ${color === undefined ? "bg-foreground/60" : ""}`}
          style={{
            width: `${Math.min(100, window.percent)}%`,
            ...(color !== undefined && { backgroundColor: color }),
          }}
        />
      </View>
      {window.resetsAt !== null && (
        <Text className="text-xs text-muted-foreground tabular-nums">
          {formatReset(window.resetsAt)}
        </Text>
      )}
    </View>
  );
}

/** Shows the plan with the use of the limit closest to its end, and every limit below it. */
export function Usage({ account }: { account: Account | undefined }) {
  if (account === undefined) {
    return <View className="h-5 w-14 rounded-full bg-muted" />;
  }

  const usage = account.usage ?? [];
  const highest = highestOf(usage);

  return (
    <View className="gap-3">
      <View className="flex-row items-baseline justify-between gap-3">
        <Text numberOfLines={1} className="shrink text-base text-foreground">
          {account.plan}
        </Text>
        <Text className={`text-base tabular-nums ${LEVEL_TEXT[levelOf(highest)]}`}>
          {highest === undefined ? "Usage unknown" : `${Math.round(highest.percent)}% used`}
        </Text>
      </View>
      {usage.map((window) => (
        <UsageMeter key={`${window.kind}-${window.model ?? ""}`} window={window} />
      ))}
    </View>
  );
}
