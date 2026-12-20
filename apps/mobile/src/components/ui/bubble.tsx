import type { ReactNode } from "react";
import { View } from "react-native";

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

/** The bubble of the thread: the shape and the color around the content of a message. */
export function Bubble({
  children,
  variant = "muted",
}: {
  children: ReactNode;
  variant?: BubbleVariant;
}) {
  return (
    <View
      className={`rounded-[18px] px-3.5 py-2 ${VARIANTS[variant]}`}
      style={{ borderCurve: "continuous" }}
    >
      {children}
    </View>
  );
}
