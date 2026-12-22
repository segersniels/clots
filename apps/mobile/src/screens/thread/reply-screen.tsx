import type { Message as ThreadMessage } from "@clots/contracts";
import { Stack } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import { X } from "lucide-react-native";
import {
  type ComponentRef,
  type ReactElement,
  type ReactNode,
  type RefObject,
  useRef,
  useState,
} from "react";
import { BackHandler, FlatList, Pressable, StyleSheet, useColorScheme, View } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import Animated, {
  convertToRGBA,
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";

import { EvenBlur } from "@/components/ui/even-blur";
import { BlurTarget } from "@/components/ui/header-blur";
import { TopFade } from "@/components/ui/scroll-fade";
import { useCssVariable } from "@/hooks/use-css-variable";
import { useMountEffect } from "@/hooks/use-mount-effect";
import { translucent } from "@/utils/translucent";

import { ThreadBackButton, TITLE_OVERHANG } from "./thread-header";

/** A bubble, or a mark on the screen, that the reply measures to know where the message moves. */
type Measured = RefObject<ComponentRef<typeof View> | null>;

/** The message that the operator replies to, and its bubble in the thread. */
interface ReplyTo {
  /** The row of the message in the thread, which hides while the message stands on the reply screen. */
  readonly rowKey: string;
  readonly message: ThreadMessage;
  readonly bubble: Measured;
}

/** The space between the message and the field. */
const FIELD_GAP = 16;

/** The list of the reply screen has one row, which is the message. */
const ONE_MESSAGE = [null];

/**
 * How strong the bubble of a bot is over the blur. It is a clear layer of the text color, as in Dots,
 * so it stands out from the blur everywhere, also where a blue bubble lies under it.
 */
const BUBBLE_OPACITY = { light: 0.05, dark: 0.08 } as const;

const BLUR_RADIUS = 40;
const BACKDROP_FADE_MS = 200;

/** The backdrop goes away in step with the message, so the message does not move over sharp text. */
const BACKDROP_CLOSE_MS = 300;

/** The only motion of the reply screen when the operator asked for less motion. */
const LESS_MOTION_FADE_MS = 150;

const MOVE_SPRING = { duration: 300, dampingRatio: 1 } as const;

/**
 * Mixes two colors by how much of each one covers the screen. `interpolateColor` ignores that, so the
 * dark color of a nearly clear bubble would make the bubble too dark halfway.
 */
const blend = (from: string, to: string, share: number) => {
  "worklet";
  const [fromRed, fromGreen, fromBlue, fromAlpha] = convertToRGBA(from);
  const [toRed, toGreen, toBlue, toAlpha] = convertToRGBA(to);
  const fromCover = fromAlpha * (1 - share);
  const toCover = toAlpha * share;
  const alpha = fromCover + toCover;
  const channel = (a: number, b: number) =>
    Math.round(((a * fromCover + b * toCover) / alpha) * 255);

  return `rgba(${channel(fromRed, toRed)}, ${channel(fromGreen, toGreen)}, ${channel(fromBlue, toBlue)}, ${alpha})`;
};

/** Reads where a view starts on the screen and how high it is, or nothing when the view is gone. */
const measure = (view: Measured) =>
  new Promise<{ top: number; bottom: number } | undefined>((resolve) => {
    if (view.current === null) {
      resolve(undefined);

      return;
    }

    view.current.measureInWindow((_x, y, _width, height) =>
      resolve(height > 0 ? { top: y, bottom: y + height } : undefined),
    );
  });

/**
 * Holds the reply that the operator writes. The message moves from its place in the thread to the
 * field, and back when the reply closes. The thread and the message ride the keyboard together, so
 * the distance between the two places stays the same while the keyboard moves.
 */
export function useReplyScreen(dockHeight: number) {
  const [replyTo, setReplyTo] = useState<ReplyTo>();
  /**
   * The row of the last reply. It keeps its style after the reply ends, because a row that loses the
   * style in the frame in which it shows again stays hidden.
   */
  const [repliedRowKey, setRepliedRowKey] = useState<string>();
  const [closing, setClosing] = useState(false);
  const lessMotion = useReducedMotion();
  const headerHeight = useHeaderHeight();
  const backdropOpacity = useSharedValue(0);
  const messageOpacity = useSharedValue(0);
  const distance = useSharedValue(0);
  /** The row in the thread hides in the same frame in which the message shows on the reply screen. */
  const rowOpacity = useSharedValue(1);
  const rowStyle = useAnimatedStyle(() => ({ opacity: rowOpacity.get() }));
  const fadeStyle = useAnimatedStyle(() => ({ opacity: backdropOpacity.get() }));
  const solidBubble = useCssVariable("--bubble-received");
  const clearBubble = translucent(
    useCssVariable("--foreground"),
    useColorScheme() === "dark" ? BUBBLE_OPACITY.dark : BUBBLE_OPACITY.light,
  );
  // The bubble leaves the thread in its own color, because sharp text would show through a clear one.
  const bubbleStyle = useAnimatedStyle(() => ({
    backgroundColor: blend(solidBubble, clearBubble, backdropOpacity.get()),
  }));
  /** Marks where the bottom of the bubble rests. It does not move with the message. */
  const restingPlace: Measured = useRef(null);
  /** The reply screen, whose height stays the same while the keyboard moves. */
  const screen: Measured = useRef(null);
  /** How far the operator scrolled a long message, which moves its bubble below the resting place. */
  const scrolledUp = useRef(0);
  const entered = useRef(false);

  const fadeIn = () =>
    withTiming(1, {
      duration: lessMotion ? LESS_MOTION_FADE_MS : BACKDROP_FADE_MS,
      reduceMotion: ReduceMotion.Never,
    });
  const fadeOut = (onFaded?: () => void) =>
    withTiming(
      0,
      {
        duration: lessMotion ? LESS_MOTION_FADE_MS : BACKDROP_CLOSE_MS,
        reduceMotion: ReduceMotion.Never,
      },
      onFaded,
    );

  /** Reads how far the bubble in the thread is from the resting place of the message, or nothing when the thread does not hold it. */
  const distanceToThread = async (bubble: Measured) => {
    const [inThread, resting] = await Promise.all([measure(bubble), measure(restingPlace)]);
    if (inThread === undefined || resting === undefined) {
      return undefined;
    }

    return inThread.bottom - resting.bottom;
  };

  /** Reads the way back to the thread, or nothing when the message would go out of sight. */
  const distanceBack = async (bubble: Measured) => {
    const [away, inThread, whole] = await Promise.all([
      distanceToThread(bubble),
      measure(bubble),
      measure(screen),
    ]);

    if (away === undefined || inThread === undefined || whole === undefined) {
      return undefined;
    }

    // The keyboard closes with the reply, so the place in the thread is the one without the keyboard.
    const resting = whole.bottom - dockHeight - FIELD_GAP;
    const bottom = resting + away;
    const top = bottom - (inThread.bottom - inThread.top);

    return bottom > headerHeight && top < resting ? away : undefined;
  };

  const start = (next: ReplyTo) => {
    scrolledUp.current = 0;
    entered.current = false;
    backdropOpacity.set(0);
    messageOpacity.set(0);
    distance.set(0);
    rowOpacity.set(1);
    setClosing(false);
    setReplyTo(next);
    setRepliedRowKey(next.rowKey);
  };

  /** Moves the message out of the thread, once the reply screen knows its own places. */
  const enter = async (onEntered: () => void) => {
    if (replyTo === undefined || entered.current) {
      return;
    }

    entered.current = true;

    const away = lessMotion ? undefined : await distanceToThread(replyTo.bubble);
    backdropOpacity.set(fadeIn());

    if (away === undefined) {
      messageOpacity.set(fadeIn());
    } else {
      messageOpacity.set(1);
      distance.set(away);
      distance.set(withSpring(0, MOVE_SPRING));
    }

    rowOpacity.set(0);
    onEntered();
  };

  const followScroll = (offset: number) => {
    scrolledUp.current = offset;
  };

  const end = () => {
    rowOpacity.set(1);
    setReplyTo(undefined);
    setClosing(false);
  };

  /** Closes the reply. The message goes back to its place, or fades when the operator sent the reply. */
  const close = async ({ sent }: { sent: boolean }) => {
    if (replyTo === undefined || closing) {
      return;
    }

    setClosing(true);
    const away = lessMotion || sent ? undefined : await distanceBack(replyTo.bubble);
    const ended = () => {
      "worklet";
      scheduleOnRN(end);
    };

    backdropOpacity.set(fadeOut());

    if (away === undefined) {
      messageOpacity.set(fadeOut(ended));

      return;
    }

    distance.set(withSpring(away - scrolledUp.current, MOVE_SPRING, ended));
  };

  return {
    replyTo,
    closing,
    repliedRowKey,
    rowStyle,
    screen,
    fadeStyle,
    bubbleStyle,
    messageOpacity,
    distance,
    restingPlace,
    followScroll,
    start,
    enter,
    close,
  };
}

/** Shows one message over the blurred thread, just above the field, while the operator writes a reply to it. */
export function ReplyScreen({
  reply,
  thread,
  dockHeight,
  onEntered,
  onClose,
  children,
}: {
  reply: ReturnType<typeof useReplyScreen>;
  /** The messages under the reply, which Android blurs. */
  thread: Measured;
  dockHeight: number;
  /** Runs when the message starts to move, so the keyboard opens together with it. */
  onEntered: () => void;
  onClose: () => void;
  /** The message. */
  children: ReactNode;
}) {
  const {
    closing,
    fadeStyle,
    distance,
    enter,
    followScroll,
    messageOpacity,
    restingPlace,
    screen,
  } = reply;
  const content = useRef<ComponentRef<typeof View>>(null);
  const insets = useSafeAreaInsets();
  const headerHeight = useHeaderHeight();
  const background = useCssVariable("--background");
  const dark = useColorScheme() === "dark";
  // The Android blur makes a dark thread lighter, so a thin tint would leave the field darker than it.
  const tintOpacity = process.env.EXPO_OS === "android" && dark ? 0.85 : 0.6;
  const messageStyle = useAnimatedStyle(() => ({
    opacity: messageOpacity.get(),
    transform: [{ translateY: distance.get() }],
  }));

  // The back button and the back gesture of Android close the reply, not the thread.
  useMountEffect(() => {
    const back = BackHandler.addEventListener("hardwareBackPress", () => {
      onClose();

      return true;
    });

    return () => back.remove();
  });

  const tint = (
    <View
      style={[StyleSheet.absoluteFill, { backgroundColor: translucent(background, tintOpacity) }]}
    />
  );

  return (
    <View ref={screen} collapsable={false} style={StyleSheet.absoluteFill}>
      <BlurTarget ref={content} style={{ flex: 1 }}>
        {process.env.EXPO_OS === "ios" ? (
          <>
            {/* The blur of iOS breaks inside a view that fades, so it comes and goes at once and only the tint fades. */}
            {!closing && <EvenBlur target={thread} radius={BLUR_RADIUS} />}
            <Animated.View style={[StyleSheet.absoluteFill, fadeStyle]}>{tint}</Animated.View>
          </>
        ) : (
          <Animated.View style={[StyleSheet.absoluteFill, fadeStyle]}>
            <EvenBlur target={thread} radius={BLUR_RADIUS} />
            {tint}
          </Animated.View>
        )}
        {/* The same room for the keyboard as the thread, so the message and the thread move together. */}
        <KeyboardAvoidingView
          behavior="padding"
          keyboardVerticalOffset={-insets.bottom}
          style={{ flex: 1 }}
        >
          <View style={{ flex: 1 }}>
            <View
              ref={restingPlace}
              collapsable={false}
              pointerEvents="none"
              onLayout={() => void enter(onEntered)}
              style={{ position: "absolute", bottom: dockHeight + FIELD_GAP, height: 1, width: 1 }}
            />
            <Animated.View style={[{ flex: 1 }, messageStyle]}>
              <FlatList
                // An inverted list opens at the end of a long message and stays there when the keyboard moves.
                inverted
                data={ONE_MESSAGE}
                keyExtractor={() => "message"}
                renderItem={() => children as ReactElement}
                onScroll={(event) => followScroll(event.nativeEvent.contentOffset.y)}
                scrollEventThrottle={16}
                keyboardDismissMode="interactive"
                keyboardShouldPersistTaps="handled"
                ListHeaderComponent={<View style={{ height: dockHeight + FIELD_GAP }} />}
                ListFooterComponent={<View style={{ height: headerHeight + TITLE_OVERHANG }} />}
                contentContainerClassName="px-5"
              />
            </Animated.View>
          </View>
        </KeyboardAvoidingView>
      </BlurTarget>
      {/* A long message scrolls behind the header, which blurs it as it blurs the thread. */}
      <Animated.View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, process.env.EXPO_OS === "android" && fadeStyle]}
      >
        <TopFade behindHeader blurTarget={content} />
      </Animated.View>
    </View>
  );
}

/** Puts a close button in the header while a reply is open, in place of the way back to the bot list. */
export function ReplyHeader({ open, onClose }: { open: boolean; onClose: () => void }) {
  const foreground = useCssVariable("--foreground");

  if (process.env.EXPO_OS === "ios") {
    return (
      <>
        <Stack.Screen options={{ headerBackVisible: !open, gestureEnabled: !open }} />
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Button
            icon="xmark"
            accessibilityLabel="Close"
            hidden={!open}
            onPress={onClose}
          />
        </Stack.Toolbar>
      </>
    );
  }

  return (
    <Stack.Screen
      options={{
        headerBackVisible: false,
        // An empty side stays a view. Without it, Android builds the header again and the character blinks.
        headerLeft: () => (open ? <View /> : <ThreadBackButton />),
        headerRight: () =>
          open ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close"
              onPress={onClose}
              className="size-11 items-center justify-center rounded-full bg-popover active:bg-accent"
              style={{ borderWidth: 1, borderColor: translucent(foreground, 0.1) }}
            >
              <X size={22} color={foreground} />
            </Pressable>
          ) : (
            <View />
          ),
      }}
    />
  );
}
