import { BlurView } from "expo-blur";
import { type ComponentRef, type RefObject, useState } from "react";
import { PixelRatio, StyleSheet, type View } from "react-native";

/**
 * Turns a radius of iOS and CSS into one of Android, which counts in pixels, blurs a copy at a
 * quarter of the size, and takes a radius of 1 / 0.577 times the spread of the blur.
 */
const toAndroidRadius = (radius: number) => (radius * PixelRatio.get()) / 4 / 0.577;

/** Blurs all the content of the target with one radius. */
export function EvenBlur({
  target,
  radius,
}: {
  target: RefObject<ComponentRef<typeof View> | null>;
  radius: number;
}) {
  // `expo-blur` finds its target after its first render and then drops the radius, so only a later change of it counts.
  const [targetFound, setTargetFound] = useState(false);

  return (
    <BlurView
      pointerEvents="none"
      blurTarget={target}
      blurMethod="dimezisBlurViewSdk31Plus"
      onLayout={() => setTargetFound(true)}
      // The radius is the intensity over the reduction. A low intensity keeps the tint almost clear.
      intensity={targetFound ? 1 : 0.5}
      blurReductionFactor={1 / toAndroidRadius(radius)}
      style={StyleSheet.absoluteFill}
    />
  );
}
