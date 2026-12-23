import { GlassView, isLiquidGlassAvailable } from "expo-glass-effect";
import type { ComponentProps, ReactNode } from "react";
import { StyleSheet, View, type ViewStyle } from "react-native";
import Animated from "react-native-reanimated";

import { useCssVariable } from "@/hooks/use-css-variable";
import { useReduceTransparency } from "@/hooks/use-reduce-transparency";
import { translucent } from "@/utils/translucent";

/** The glass as a view that a layout animation can move, so the glass keeps the size of the surface while it grows or shrinks. */
const AnimatedGlassView = Animated.createAnimatedComponent(GlassView);

/** The width of the rim of the glass. The content keeps clear of it. */
const GLASS_RIM = 1;

/**
 * Draws the round surface of a control that the app builds itself, such as a button of a sheet
 * header or the message field. It has the glass of the bar items of iOS 26, so it looks like a
 * control of the system.
 */
export function GlassSurface({
  className,
  radius = 999,
  fallbackStyle,
  layout,
  children,
}: {
  /** Gives the surface its size and the layout of its content, such as a circle or a pill. */
  className: string;
  /** The corner radius. A large one makes a circle or a pill. */
  radius?: number;
  /** The look without glass: before iOS 26, or when the operator asked for less transparency. A muted fill by default. */
  fallbackStyle?: ViewStyle;
  /** Animates a change of the size of the surface. */
  layout?: ComponentProps<typeof Animated.View>["layout"];
  children: ReactNode;
}) {
  const muted = useCssVariable("--muted");
  const foreground = useCssVariable("--foreground");
  const reduceTransparency = useReduceTransparency();
  const glass = isLiquidGlassAvailable() && !reduceTransparency;
  const content = <View className={className}>{children}</View>;
  // Reanimated takes no `layout` that is set to undefined.
  const layoutProps = layout === undefined ? {} : { layout };

  if (!glass) {
    return (
      <Animated.View
        {...layoutProps}
        style={[
          { overflow: "hidden", borderRadius: radius },
          fallbackStyle ?? { backgroundColor: translucent(muted, 0.6) },
        ]}
      >
        {content}
      </Animated.View>
    );
  }

  return (
    <View>
      {/* The glass lies behind the content. A menu that opens from a button inside a glass view grows out of the whole glass. */}
      <AnimatedGlassView
        {...layoutProps}
        pointerEvents="none"
        glassEffectStyle="regular"
        style={[
          StyleSheet.absoluteFill,
          {
            // The glass draws its own edge, so it needs the shape of the surface.
            borderRadius: radius,
            overflow: "hidden",
            // A bar item of the system has a rim and a soft shadow, which the glass alone does not draw.
            borderWidth: GLASS_RIM,
            borderColor: translucent(foreground, 0.08),
            boxShadow: "0 2px 10px rgba(0, 0, 0, 0.08)",
          },
        ]}
      />
      {/* The content has the size and the motion of the glass, so it never shows outside the glass while that grows. */}
      <Animated.View
        {...layoutProps}
        style={{
          overflow: "hidden",
          borderRadius: radius,
          borderWidth: GLASS_RIM,
          borderColor: "transparent",
        }}
      >
        {content}
      </Animated.View>
    </View>
  );
}
