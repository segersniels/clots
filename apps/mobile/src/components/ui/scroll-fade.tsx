import { LinearGradient } from "expo-linear-gradient";
import { useHeaderHeight } from "expo-router/react-navigation";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useCssVariable } from "@/hooks/use-css-variable";
import { translucent } from "@/utils/translucent";

/** How far the fade reaches under the header. */
const FADE_UNDER_HEADER = 16;

/**
 * Fades the content out under a header that the content scrolls under, as the chat pane of the web
 * client does. The status bar gets a solid background, so no text shows behind the clock.
 */
export function TopFade() {
  const background = useCssVariable("--background");
  const headerHeight = useHeaderHeight();
  const { top } = useSafeAreaInsets();
  const height = headerHeight + FADE_UNDER_HEADER;

  // Only the header of iOS lets the content scroll under it.
  if (process.env.EXPO_OS !== "ios") {
    return null;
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
