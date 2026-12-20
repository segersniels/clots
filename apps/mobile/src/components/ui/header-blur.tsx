import type { ComponentRef, ReactNode, Ref, RefObject } from "react";
import { View, type ViewStyle } from "react-native";

/**
 * Holds the content that the Android header blur reads. On iOS it is a plain view: the iOS blur
 * reads what is behind it by itself, and the iOS build does not link `expo-blur`.
 */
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
    <View ref={ref} style={style}>
      {children}
    </View>
  );
}

/** Blurs the content under the header on Android. iOS uses `modules/variable-blur` instead. */
export function HeaderBlur(_props: {
  target: RefObject<ComponentRef<typeof View> | null>;
  height: number;
  maxRadius: number;
}) {
  return null;
}
