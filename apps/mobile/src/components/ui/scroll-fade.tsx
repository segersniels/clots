import { LinearGradient } from "expo-linear-gradient";
import { useHeaderHeight } from "expo-router/react-navigation";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useCssVariable } from "@/hooks/use-css-variable";
import { translucent } from "@/utils/translucent";

/** How far the fade reaches under the header. */
const FADE_UNDER_HEADER = 16;

/**
 * Fades the content out at the header, as the chat pane of the web client does. On iOS the content
 * scrolls under the header, and the status bar gets a solid background, so no text shows behind
 * the clock. On Android the content starts under the header, and the fade softens the cut there.
 */
export function TopFade() {
  const background = useCssVariable("--background");
  const headerHeight = useHeaderHeight();
  const { top } = useSafeAreaInsets();
  const height = headerHeight + FADE_UNDER_HEADER;

  if (process.env.EXPO_OS !== "ios") {
    return (
      <LinearGradient
        pointerEvents="none"
        colors={[background, translucent(background, 0)]}
        style={{ position: "absolute", top: 0, right: 0, left: 0, height: FADE_UNDER_HEADER }}
      />
    );
  }

  return (
    <LinearGradient
      pointerEvents="none"
      colors={[background, background, translucent(background, 0)]}
      locations={[0, top / height, 1]}
      style={{ position: "absolute", top: 0, right: 0, left: 0, height }}
    />
  );
}
