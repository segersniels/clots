import type { ComponentProps, ReactNode } from "react";
import { View } from "react-native";
import Animated from "react-native-reanimated";

const VARIANTS = {
  default: "bg-bubble-sent",
  muted: "bg-bubble-received",
  outline: "border border-border bg-background",
} as const;

export type BubbleVariant = keyof typeof VARIANTS;

/** Puts one message on the bot's side or on the operator's side of the thread. */
export function Message({
  children,
  align = "start",
  sending = false,
}: {
  children: ReactNode;
  align?: "start" | "end";
  /** The server has not stored the message yet, so it shows quieter. */
  sending?: boolean;
}) {
  return (
    <View
      className={`max-w-[85%] gap-1 ${align === "end" ? "items-end self-end" : "items-start self-start"} ${sending ? "opacity-60" : ""}`}
    >
      {children}
    </View>
  );
}

/** The bubble of the thread: the shape and the color around the content of a message, as in ChatGPT. */
export function Bubble({
  children,
  variant = "muted",
  layout,
  style,
}: {
  children: ReactNode;
  variant?: BubbleVariant;
  /** Animates a change of the size of the bubble, such as the activity of the bot that grows into its reply. */
  layout?: ComponentProps<typeof Animated.View>["layout"];
  /** Changes the look for one place, such as the color over a blur. */
  style?: ComponentProps<typeof Animated.View>["style"];
}) {
  // Reanimated takes no `layout` that is set to undefined.
  const layoutProps = layout === undefined ? {} : { layout };

  return (
    <Animated.View
      {...layoutProps}
      // A growing bubble clips its content, which already has its final size.
      className={`overflow-hidden rounded-[22px] px-4 py-3 ${VARIANTS[variant]}`}
      style={[{ borderCurve: "continuous" }, style]}
    >
      {children}
    </Animated.View>
  );
}
