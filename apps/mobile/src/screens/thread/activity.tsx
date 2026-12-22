import type { ThreadLiveState, TraceStepKind } from "@clots/contracts";
import { View } from "react-native";
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from "react-native-reanimated";

import { useMountEffect } from "@/hooks/use-mount-effect";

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

/** The time from a quiet dot to a bright one. A whole pulse, there and back, takes twice as long. */
const PULSE_MS = 600;

/** The delay of each dot, so the pulse runs from left to right. */
const DOT_DELAYS = [0, 150, 300];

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

/** Shows that the bot works: the emoji of its step and three pulsing dots, as tall as one line of text. */
export function Activity({ live }: { live: ThreadLiveState }) {
  const emoji = activityEmoji(live);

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
        {DOT_DELAYS.map((delay) => (
          <Dot key={delay} delay={delay} />
        ))}
      </View>
    </View>
  );
}

/** Pulses one dot on the UI thread. The pulse only fades, so it stays the same with less motion. */
function Dot({ delay }: { delay: number }) {
  const pulse = useSharedValue(0);
  const style = useAnimatedStyle(() => ({ opacity: 0.35 + 0.25 * pulse.get() }));

  useMountEffect(() => {
    pulse.set(
      withDelay(
        delay,
        withRepeat(
          withTiming(1, {
            duration: PULSE_MS,
            easing: Easing.inOut(Easing.ease),
            reduceMotion: ReduceMotion.Never,
          }),
          -1,
          true,
          undefined,
          ReduceMotion.Never,
        ),
        ReduceMotion.Never,
      ),
    );
  });

  return <Animated.View className="size-2.5 rounded-full bg-muted-foreground" style={style} />;
}
