import { BlurTargetView, BlurView } from "expo-blur";
import type { ComponentRef, ReactNode, Ref, RefObject } from "react";
import { View, type ViewStyle } from "react-native";

/**
 * Sets how many bands the Android blur is made of. Android blurs a whole view at one strength, so the
 * blur fades out through bands that each show less of it than the one above, as the iOS variable blur does.
 */
const BANDS = 12;

/** Holds the content that the header blur reads. Android blurs only the content inside a blur target. */
export function BlurTarget({
  ref,
  style,
  children,
}: {
  ref: Ref<ComponentRef<typeof View>>;
  style: ViewStyle;
  children: ReactNode;
}) {
  return (
    <BlurTargetView ref={ref} style={style}>
      {children}
    </BlurTargetView>
  );
}

/**
 * Blurs the content under the header: fully at the top, and less in each band below it. The bands fade
 * by opacity, because Android scales the content down before it blurs it, so a smaller radius looks
 * almost the same.
 */
export function HeaderBlur({
  target,
  height,
  maxRadius,
}: {
  target: RefObject<ComponentRef<typeof View> | null>;
  height: number;
  maxRadius: number;
}) {
  const bandHeight = height / BANDS;

  return Array.from({ length: BANDS }, (_, band) => (
    <BlurView
      key={band}
      pointerEvents="none"
      blurTarget={target}
      blurMethod="dimezisBlurViewSdk31Plus"
      // A low intensity with a matching reduction keeps the radius, and the tint, which grows with the intensity, stays almost clear.
      intensity={maxRadius / 4}
      blurReductionFactor={0.25}
      style={{
        // The square starts the blur almost clear at the bottom, so its edge does not show as a line.
        opacity: ((BANDS - band) / BANDS) ** 2,
        position: "absolute",
        top: band * bandHeight,
        right: 0,
        left: 0,
        height: bandHeight,
      }}
    />
  ));
}
