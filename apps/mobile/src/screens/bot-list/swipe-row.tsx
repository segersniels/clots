import type { BotSummary } from "@clots/contracts";
import * as Haptics from "expo-haptics";
import { Bell, BellDot, Pin, PinOff } from "lucide-react-native";
import { createContext, use, useState, useSyncExternalStore, type ReactNode } from "react";
import { Pressable, View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { useCssVariable } from "@/hooks/use-css-variable";
import { useMountEffect } from "@/hooks/use-mount-effect";
import { useStore } from "@/hooks/use-store";
import { server } from "@/utils/server";

/** The width that a short swipe moves a row. The action shows in it, less the gap to the row. */
const REVEALED = 72;

/** The gap between a row and the action beside it. */
const ACTION_GAP = 8;

/** Where the icon stands from the outer edge of its action: centered at the short swipe. */
const ICON_INSET = (REVEALED - ACTION_GAP - 20) / 2;

/** A release faster than this, in the open direction, commits the action as a full swipe does. */
const FLICK = 800;

/** Brings a row back with the speed of the finger, and without a swing past its place. */
const CLOSE_SPRING = { duration: 400, dampingRatio: 0.8, overshootClamping: true };

/** The row that is open now. Only one row stays open at a time. */
let openRow: { botId: string; close: () => void } | undefined;

const openRowListeners = new Set<() => void>();

function setOpenRow(row: typeof openRow) {
  openRow = row;
  openRowListeners.forEach((listener) => listener());
}

function subscribeToOpenRow(listener: () => void) {
  openRowListeners.add(listener);

  return () => void openRowListeners.delete(listener);
}

/** Closes the open row, for a list that scrolls. */
export function closeSwipedRow() {
  openRow?.close();
}

/**
 * Covers a part of the list while a row is open. The first press anywhere in the list then only
 * closes the row, so a press that was meant to dismiss opens no thread.
 */
export function SwipeDismissLayer() {
  const rowOpen = useSyncExternalStore(subscribeToOpenRow, () => openRow !== undefined);
  if (!rowOpen) {
    return null;
  }

  return <Pressable accessible={false} className="absolute inset-0" onPress={closeSwipedRow} />;
}

/** Whether a finger swipes a row now. A swipe is not a press, so the long press of a row checks this. */
let swipeActive = false;

/** Checks whether a finger swipes a row now. */
export function isSwipeActive() {
  return swipeActive;
}

/**
 * Counts the swipes of a row. A row sits inside the native menu view, where a swipe does not end
 * the press of the row, so the row compares this count to drop its highlight when a swipe starts.
 */
const SwipeCountContext = createContext(0);

/** Reads the count of the swipes of the row around a component. */
export function useSwipeCount() {
  return use(SwipeCountContext);
}

/**
 * Puts the two fast actions of a bot beside its row: a swipe to the right marks it as unread or
 * read, and a swipe to the left pins or unpins it. A short swipe shows the action, and a swipe
 * past the middle of the row, or a flick, does it.
 */
export function SwipeRow({ bot, children }: { bot: BotSummary; children: ReactNode }) {
  const client = useStore(server)?.client;
  const lessMotion = useReducedMotion();
  const primaryForeground = useCssVariable("--primary-foreground");
  const [swipeCount, setSwipeCount] = useState(0);
  const offset = useSharedValue(0);
  const start = useSharedValue(0);
  const width = useSharedValue(0);
  const armed = useSharedValue(false);

  const settle = () =>
    offset.set(lessMotion ? withTiming(0, { duration: 150 }) : withSpring(0, CLOSE_SPRING));

  const close = () => {
    settle();

    if (openRow?.botId === bot.id) {
      setOpenRow(undefined);
    }
  };

  const markOpen = () => {
    if (openRow?.botId !== bot.id) {
      openRow?.close();
    }

    setOpenRow({ botId: bot.id, close });
  };

  // A row that leaves the list is not the open row any more.
  useMountEffect(() => () => {
    if (openRow?.botId === bot.id) {
      setOpenRow(undefined);
    }
  });

  const commit = (side: "unread" | "pin") => {
    close();

    if (side === "unread") {
      void client?.setBotUnread(bot.id, !bot.unread);

      return;
    }

    void client?.setBotPinned(bot.id, !bot.pinned);
  };

  const tick = () => void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

  const startSwipe = () => {
    swipeActive = true;
    setSwipeCount((count) => count + 1);
  };

  const endSwipe = () => {
    swipeActive = false;
  };

  const pan = usePanGesture({
    // A swipe starts sideways. A move up or down belongs to the list.
    activeOffsetX: [-10, 10],
    failOffsetY: [-8, 8],
    onActivate: () => {
      "worklet";
      start.set(offset.get());
      scheduleOnRN(startSwipe);
    },
    onUpdate: (event) => {
      "worklet";
      const next = start.get() + event.translationX;
      const limit = width.get();
      const over = Math.abs(next) - limit;
      // Past the width of the row, the row follows the finger less and less.
      const held = over > 0 ? Math.sign(next) * (limit + over / 8) : next;
      const nowArmed = Math.abs(held) > limit / 2;

      offset.set(held);

      // The haptic marks the frame where a release starts to do the action.
      if (nowArmed && !armed.get()) {
        scheduleOnRN(tick);
      }

      armed.set(nowArmed);
    },
    onDeactivate: (event) => {
      "worklet";
      const at = offset.get();
      const flicked =
        Math.abs(event.velocityX) > FLICK && Math.sign(event.velocityX) === Math.sign(at);
      armed.set(false);

      if (at !== 0 && (Math.abs(at) > width.get() / 2 || flicked)) {
        offset.set(
          lessMotion
            ? withTiming(0, { duration: 150 })
            : withSpring(0, { ...CLOSE_SPRING, velocity: event.velocityX }),
        );
        scheduleOnRN(commit, at > 0 ? "unread" : "pin");

        return;
      }

      if (Math.abs(at) > REVEALED / 2) {
        offset.set(withSpring(Math.sign(at) * REVEALED, CLOSE_SPRING));
        scheduleOnRN(markOpen);

        return;
      }

      scheduleOnRN(close);
    },
    onFinalize: () => {
      "worklet";
      scheduleOnRN(endSwipe);
    },
  });

  const rowStyle = useAnimatedStyle(() => ({ transform: [{ translateX: offset.get() }] }));

  // Each action is its own shape beside the row, and grows with the finger.
  const unreadStyle = useAnimatedStyle(() => ({
    width: Math.max(0, offset.get() - ACTION_GAP),
  }));

  const pinStyle = useAnimatedStyle(() => ({
    width: Math.max(0, -offset.get() - ACTION_GAP),
  }));

  const iconStyle = useAnimatedStyle(() => ({
    transform: [{ scale: withTiming(armed.get() && !lessMotion ? 1.15 : 1, { duration: 150 }) }],
  }));

  const UnreadIcon = bot.unread ? Bell : BellDot;
  const PinIcon = bot.pinned ? PinOff : Pin;

  return (
    <View onLayout={(event) => width.set(event.nativeEvent.layout.width)}>
      <Animated.View
        style={unreadStyle}
        className="absolute inset-y-0 left-0 justify-center overflow-hidden rounded-xl bg-attention"
      >
        <Pressable
          accessibilityElementsHidden
          hitSlop={ICON_INSET}
          onPress={() => commit("unread")}
          style={{ position: "absolute", left: ICON_INSET }}
        >
          <Animated.View style={iconStyle}>
            <UnreadIcon size={20} color="#ffffff" />
          </Animated.View>
        </Pressable>
      </Animated.View>
      <Animated.View
        style={pinStyle}
        className="absolute inset-y-0 right-0 justify-center overflow-hidden rounded-xl bg-primary"
      >
        <Pressable
          accessibilityElementsHidden
          hitSlop={ICON_INSET}
          onPress={() => commit("pin")}
          style={{ position: "absolute", right: ICON_INSET }}
        >
          <Animated.View style={iconStyle}>
            <PinIcon size={20} color={primaryForeground} />
          </Animated.View>
        </Pressable>
      </Animated.View>
      <GestureDetector gesture={pan}>
        <Animated.View style={rowStyle}>
          <SwipeCountContext value={swipeCount}>{children}</SwipeCountContext>
          <SwipeDismissLayer />
        </Animated.View>
      </GestureDetector>
    </View>
  );
}
