import { GlassView, isLiquidGlassAvailable } from "expo-glass-effect";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { useCssVariable } from "@/hooks/use-css-variable";
import { useReduceTransparency } from "@/hooks/use-reduce-transparency";
import { translucent } from "@/utils/translucent";

/**
 * Draws the round surface of a control that the app builds itself, such as a button of a sheet
 * header. It has the glass of the bar items of iOS 26, so it looks like a control of the system.
 */
export function GlassSurface({
  className,
  children,
}: {
  /** Gives the surface its size and the layout of its content, such as a circle or a pill. */
  className: string;
  children: ReactNode;
}) {
  const muted = useCssVariable("--muted");
  const foreground = useCssVariable("--foreground");
  const reduceTransparency = useReduceTransparency();
  const glass = isLiquidGlassAvailable() && !reduceTransparency;

  return (
    <View
      className="overflow-hidden rounded-full"
      style={{
        // Without the glass of iOS 26, the surface has a muted fill.
        backgroundColor: glass ? undefined : translucent(muted, 0.6),
        // A bar item of the system has a rim and a soft shadow, which the glass alone does not draw.
        borderWidth: glass ? 1 : 0,
        borderColor: translucent(foreground, 0.08),
        boxShadow: glass ? "0 2px 10px rgba(0, 0, 0, 0.08)" : undefined,
      }}
    >
      {glass && (
        <GlassView
          glassEffectStyle="regular"
          // The glass draws its own edge, so it needs the round shape of the surface.
          style={[StyleSheet.absoluteFill, { borderRadius: 999 }]}
        />
      )}
      <View className={className}>{children}</View>
    </View>
  );
}
