import type { ComponentRef, RefObject } from "react";
import { StyleSheet, View } from "react-native";

import { VariableBlur } from "@/components/ui/variable-blur";
import { useStore } from "@/hooks/use-store";
import { appFocused } from "@/utils/app-focus";

/**
 * How many screens high the blur is. The radius of the native blur falls to zero at its bottom edge,
 * so only the first tenth of a much higher view shows, where the radius is almost the same everywhere.
 */
const SCREENS = 10;

/** Blurs all the content behind it with one radius. */
export function EvenBlur({
  radius,
}: {
  /** The content to blur. Only Android needs it, because the iOS blur reads what is behind it. */
  target: RefObject<ComponentRef<typeof View> | null>;
  radius: number;
}) {
  const focused = useStore(appFocused);

  return (
    <View
      // iOS drops the blur when the app comes back, as in the blur of the header. A new view applies it again.
      key={focused ? "focused" : "away"}
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, { overflow: "hidden" }]}
    >
      <VariableBlur
        // The middle of the screen has the radius that the caller asked for.
        maxBlurRadius={radius / (1 - 0.5 / SCREENS)}
        style={{ position: "absolute", top: 0, right: 0, left: 0, height: `${SCREENS * 100}%` }}
      />
    </View>
  );
}
