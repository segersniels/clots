import type { ReactNode } from "react";
import { Pressable } from "react-native";
import Animated from "react-native-reanimated";
import { Text } from "@/components/ui/text";

const VARIANTS = {
  default: { box: "bg-primary", label: "text-primary-foreground" },
  outline: { box: "border border-input bg-background", label: "text-foreground" },
} as const;

/**
 * The button of the app, in the look of the web client. It answers the press at once by a small
 * scale, and commits when the finger lifts.
 */
export function Button({
  children,
  variant = "default",
  disabled = false,
  onPress,
}: {
  children: ReactNode;
  variant?: keyof typeof VARIANTS;
  disabled?: boolean;
  onPress: () => void;
}) {
  const { box, label } = VARIANTS[variant];

  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      hitSlop={6}
      pressRetentionOffset={12}
    >
      {({ pressed }) => (
        <Animated.View
          className={`h-9 flex-row items-center justify-center gap-2 rounded-lg px-3.5 ${box} ${disabled ? "opacity-50" : ""}`}
          style={{
            transform: [{ scale: pressed ? 0.97 : 1 }],
            transitionProperty: "transform",
            transitionDuration: 120,
            transitionTimingFunction: "ease-out",
          }}
        >
          <Text className={`text-sm font-medium ${label}`}>{children}</Text>
        </Animated.View>
      )}
    </Pressable>
  );
}
