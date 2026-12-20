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
export function TopFade({
  solidBelowHeader = 0,
  behindHeader = false,
}: {
  /** Keeps a band of this height under the bar solid, for a title that hangs below the bar. The fade starts under it. */
  solidBelowHeader?: number;
  /** The content scrolls behind a transparent header. iOS softens it there itself, and Android fades it to the background. */
  behindHeader?: boolean;
}) {
  const background = useCssVariable("--background");
  const headerHeight = useHeaderHeight();
  const { top } = useSafeAreaInsets();

  if (process.env.EXPO_OS !== "ios" && !behindHeader) {
    const height = solidBelowHeader + FADE_UNDER_HEADER;

    return (
      <LinearGradient
        pointerEvents="none"
        colors={[background, background, translucent(background, 0)]}
        locations={[0, solidBelowHeader / height, 1]}
        style={{ position: "absolute", top: 0, right: 0, left: 0, height }}
      />
    );
  }

  const height = headerHeight + solidBelowHeader + FADE_UNDER_HEADER;
  // Without a band, only the status bar is solid. With one, the bar and the band are solid too.
  const solidHeight = solidBelowHeader === 0 ? top : headerHeight + solidBelowHeader;

  // iOS softens the messages behind the header itself, with the scroll edge effect of the thread screen.
  if (process.env.EXPO_OS === "ios" && behindHeader) {
    return null;
  }

  return (
    <LinearGradient
      pointerEvents="none"
      colors={[background, background, translucent(background, 0)]}
      locations={[0, solidHeight / height, 1]}
      style={{ position: "absolute", top: 0, right: 0, left: 0, height }}
    />
  );
}
