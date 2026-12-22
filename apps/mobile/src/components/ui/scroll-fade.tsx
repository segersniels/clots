import { requireNativeView } from "expo";
import { LinearGradient } from "expo-linear-gradient";
import { useHeaderHeight } from "expo-router/react-navigation";
import type { ComponentRef, RefObject } from "react";
import { View, type ViewProps } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { HeaderBlur } from "@/components/ui/header-blur";
import { useCssVariable } from "@/hooks/use-css-variable";
import { useStore } from "@/hooks/use-store";
import { appFocused } from "@/utils/app-focus";
import { translucent } from "@/utils/translucent";

/**
 * Blurs the content behind it, most at its top edge and not at all at its bottom edge, with no tint.
 * It is iOS only. See `modules/variable-blur`.
 */
const VariableBlur =
  process.env.EXPO_OS === "ios"
    ? requireNativeView<ViewProps & { maxBlurRadius: number }>("VariableBlur")
    : null;

/** How far the fade reaches under the header. */
const FADE_UNDER_HEADER = 16;

/** How far the header blur reaches under the header, just below the name, as in ChatGPT. Its first points are too soft to see. */
const BLUR_UNDER_HEADER = 36;

/** The blur radius at the top of the header blur, as soft as the blur of ChatGPT. */
const MAX_BLUR_RADIUS = 6;

/**
 * Stacks three iOS blurs into one that starts almost flat. The radius of one blur grows in a straight
 * line, which blurs the first line of text at once and shows as a hard edge. Blurs of different heights
 * add up to a curve instead, close to the one measured in ChatGPT. `reach` is the part of the height.
 */
const BLUR_LAYERS = [
  { reach: 1, radius: 0.13 * MAX_BLUR_RADIUS },
  { reach: 0.85, radius: 0.57 * MAX_BLUR_RADIUS },
  { reach: 0.58, radius: 0.91 * MAX_BLUR_RADIUS },
];

/**
 * Fades the content out at the header, as the chat pane of the web client does. On iOS the content
 * scrolls under the header, and the status bar gets a solid background, so no text shows behind
 * the clock. On Android the content starts under the header, and the fade softens the cut there.
 */
export function TopFade({
  solidBelowHeader = 0,
  behindHeader = false,
  blurTarget,
}: {
  /** Keeps a band of this height under the bar solid, for a title that hangs below the bar. The fade starts under it. */
  solidBelowHeader?: number;
  /** The content scrolls behind a transparent header, which blurs it. */
  behindHeader?: boolean;
  /** The view around the content behind the header. The Android blur reads only the content inside it. */
  blurTarget?: RefObject<ComponentRef<typeof View> | null>;
}) {
  const background = useCssVariable("--background");
  const headerHeight = useHeaderHeight();
  const { top } = useSafeAreaInsets();
  const focused = useStore(appFocused);

  // Android blurs the content behind the header in bands, as the iOS blur below does in one view.
  if (blurTarget && behindHeader && process.env.EXPO_OS === "android") {
    return (
      <HeaderBlur
        target={blurTarget}
        height={headerHeight + BLUR_UNDER_HEADER}
        maxRadius={MAX_BLUR_RADIUS}
      />
    );
  }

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

  // iOS blurs the content behind the header, more towards the top, as ChatGPT does.
  if (VariableBlur && behindHeader) {
    return (
      <View
        // iOS rebuilds the blur's own filters when the app comes back, which drops the variable blur. A new view applies it again.
        key={focused ? "focused" : "away"}
        pointerEvents="none"
        style={{
          position: "absolute",
          top: 0,
          right: 0,
          left: 0,
          height: headerHeight + BLUR_UNDER_HEADER,
        }}
      >
        {BLUR_LAYERS.map(({ reach, radius }) => (
          <VariableBlur
            key={reach}
            maxBlurRadius={radius}
            style={{ position: "absolute", top: 0, right: 0, left: 0, height: `${reach * 100}%` }}
          />
        ))}
      </View>
    );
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
