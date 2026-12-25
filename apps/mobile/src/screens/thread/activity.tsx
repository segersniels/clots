import type { ThreadLiveState, TraceStepKind } from "@clots/contracts";
import { useIsFocused } from "expo-router";
import { View } from "react-native";
import Animated, { FadeIn, FadeOut, ReduceMotion } from "react-native-reanimated";

/** The emoji of each kind of step. A step without a kind, such as one of an older server, shows the wrench. */
const STEP_EMOJI: Readonly<Record<TraceStepKind, string>> = {
  read: "📄",
  edit: "✏️",
  search: "🔍",
  command: "💻",
  web: "🌐",
  browser: "🖥️",
  message: "💬",
  tool: "🔧",
};

/** The emoji while the bot thinks: before its first tool call and between two of them. */
const THINKING_EMOJI = "🧠";

/** One wave over the three dots, in milliseconds. */
const WAVE_MS = 1200;

/** The time from the start of one dot to the start of the next one, so the light runs from left to right. */
const DOT_STEP_MS = 200;

/**
 * Lights a dot up and dims it again in the first half of the wave. In the second half the dot rests,
 * so the light leaves the last dot before the first one starts again.
 */
const WAVE_STYLE = {
  opacity: 0.35,
  animationName: {
    "0%": { opacity: 0.35 },
    "25%": { opacity: 0.9 },
    "50%": { opacity: 0.35 },
    "100%": { opacity: 0.35 },
  },
  animationDuration: WAVE_MS,
  animationTimingFunction: "ease-in-out",
  animationIterationCount: "infinite",
} as const;

/** Swaps the emoji when the step changes: the new one fades in over the old one. A fade stays with less motion. */
const EMOJI_IN = FadeIn.duration(150).reduceMotion(ReduceMotion.Never);
const EMOJI_OUT = FadeOut.duration(150).reduceMotion(ReduceMotion.Never);

/** Picks the emoji of what the bot does now: the running step, or thinking. */
export function activityEmoji(live: ThreadLiveState) {
  const runningStep = live.steps.find((step) => step.status === "running");

  if (runningStep !== undefined) {
    return STEP_EMOJI[runningStep.kind ?? "tool"];
  }

  // A finished step that stays after the turn shows what the bot did last.
  const lastStep = live.steps.at(-1);
  if (live.status !== "working" && lastStep !== undefined) {
    return STEP_EMOJI[lastStep.kind ?? "tool"];
  }

  return THINKING_EMOJI;
}

/** Shows that the bot works: the emoji of its step and three dots that light up one by one, as tall as one line of text. */
export function Activity({ live }: { live: ThreadLiveState }) {
  const emoji = activityEmoji(live);
  const screenFocused = useIsFocused();

  return (
    <View
      accessible
      accessibilityLabel="Working"
      className="h-[22px] flex-row items-center gap-2.5"
    >
      <View
        className="size-[22px]"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <Animated.Text
          key={emoji}
          entering={EMOJI_IN}
          exiting={EMOJI_OUT}
          // An emoji is larger than its font size, and iOS cuts off what is outside the text. So the text reaches past its place.
          className="absolute -inset-2 py-2 text-center"
          style={{ fontSize: 22, lineHeight: 22 }}
        >
          {emoji}
        </Animated.Text>
      </View>
      <View className="flex-row gap-[5px]">
        {[0, 1, 2].map((dot) => (
          <Animated.View
            key={dot}
            className="size-2.5 rounded-full bg-muted-foreground"
            // The light only fades, so it stays the same with less motion.
            style={{
              ...WAVE_STYLE,
              animationDelay: dot * DOT_STEP_MS,
              animationPlayState: screenFocused ? "running" : "paused",
            }}
          />
        ))}
      </View>
    </View>
  );
}
