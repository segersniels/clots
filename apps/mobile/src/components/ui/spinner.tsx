import { useIsFocused } from "expo-router";
import { LoaderCircle } from "lucide-react-native";
import Animated, { useReducedMotion } from "react-native-reanimated";

import { useCssVariable } from "@/hooks/use-css-variable";

/** One full turn. */
const TURN = {
  from: { transform: [{ rotate: "0deg" }] },
  to: { transform: [{ rotate: "360deg" }] },
};

/**
 * Shows that work is in progress, with the spinner of the web client. The turn runs on a view
 * around the icon, so the icon is not drawn again on each frame. With reduced motion, or when it is
 * not `turning`, the icon stays still. It also holds still on a screen that another one covers.
 */
export function Spinner({
  size = 14,
  turning = true,
  color,
}: {
  size?: number;
  turning?: boolean;
  /** The color of the icon. Without it, the icon has the text color. */
  color?: string;
}) {
  const foreground = useCssVariable("--foreground");
  const reduceMotion = useReducedMotion();
  const screenFocused = useIsFocused();

  return (
    <Animated.View
      style={
        turning && !reduceMotion
          ? {
              animationName: TURN,
              animationDuration: "1s",
              animationTimingFunction: "linear",
              animationIterationCount: "infinite",
              animationPlayState: screenFocused ? "running" : "paused",
            }
          : undefined
      }
    >
      <LoaderCircle size={size} color={color ?? foreground} strokeWidth={2} />
    </Animated.View>
  );
}
