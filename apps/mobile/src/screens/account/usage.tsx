import { COLOR_HEX } from "@clots/character/traits";
import { formatReset } from "@clots/client-runtime";
import type { Account, UsageWindow } from "@clots/contracts";
import * as Haptics from "expo-haptics";
import { ChevronRight, Gauge } from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";
import Animated, { cubicBezier, FadeIn, ReduceMotion } from "react-native-reanimated";

import { SheetRow, SheetRowLabel, SheetRowValue } from "@/components/ui/sheet";
import { Text } from "@/components/ui/text";
import { useCssVariable } from "@/hooks/use-css-variable";
import { translucent } from "@/utils/translucent";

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
  const foreground = useCssVariable("--foreground");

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
          className="h-full rounded-full"
          style={{
            width: `${Math.min(100, window.percent)}%`,
            backgroundColor: color ?? translucent(foreground, 0.6),
          }}
        />
      </View>
      {window.resetsAt !== null && (
        <Text className="text-[13px] text-muted-foreground tabular-nums">
          {formatReset(window.resetsAt)}
        </Text>
      )}
    </View>
  );
}

/** How the chevron turns and the meters come in. */
const UNFOLD_EASING = cubicBezier(0.23, 1, 0.32, 1);

const METERS_IN = FadeIn.duration(150).reduceMotion(ReduceMotion.Never);

/**
 * Shows the plan with the use of the limit closest to its end. A press unfolds every limit under
 * the row, as the account menu of the web client does.
 */
export function PlanRow({ account }: { account: Account | undefined }) {
  const [open, setOpen] = useState(false);
  const mutedForeground = useCssVariable("--muted-foreground");
  const icon = <Gauge size={18} color={mutedForeground} />;

  if (account === undefined) {
    return (
      <SheetRow>
        {icon}
        <View className="h-3.5 w-14 rounded-full bg-muted" />
      </SheetRow>
    );
  }

  const usage = account.usage ?? [];
  const highest = highestOf(usage);

  // Without usage, the row has nothing to unfold.
  if (highest === undefined) {
    return (
      <SheetRow>
        {icon}
        <SheetRowLabel>{account.plan}</SheetRowLabel>
        <SheetRowValue>Usage unknown</SheetRowValue>
      </SheetRow>
    );
  }

  return (
    <>
      <SheetRow
        accessibilityState={{ expanded: open }}
        onPress={() => {
          void Haptics.selectionAsync();
          setOpen(!open);
        }}
      >
        {icon}
        <SheetRowLabel>{account.plan}</SheetRowLabel>
        <SheetRowValue className={LEVEL_TEXT[levelOf(highest)]}>
          {`${Math.round(highest.percent)}% used`}
        </SheetRowValue>
        <Animated.View
          className="-mr-1"
          style={{
            transform: [{ rotate: open ? "90deg" : "0deg" }],
            transitionProperty: "transform",
            transitionDuration: 200,
            transitionTimingFunction: UNFOLD_EASING,
          }}
        >
          <ChevronRight size={18} color={mutedForeground} />
        </Animated.View>
      </SheetRow>
      {open && (
        // The meters start at the label of the row: its padding, its icon and its gap.
        <Animated.View entering={METERS_IN} className="gap-2.5 pt-1 pr-2.5 pb-2 pl-[38px]">
          {usage.map((window) => (
            <UsageMeter key={`${window.kind}-${window.model ?? ""}`} window={window} />
          ))}
        </Animated.View>
      )}
    </>
  );
}
