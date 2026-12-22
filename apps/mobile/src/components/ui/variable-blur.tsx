import { requireNativeView } from "expo";
import type { ViewProps } from "react-native";

const NativeVariableBlur =
  process.env.EXPO_OS === "ios"
    ? requireNativeView<ViewProps & { maxBlurRadius: number }>("VariableBlur")
    : null;

/**
 * Blurs the content behind it, most at its top edge and not at all at its bottom edge, with no tint.
 * It is iOS only. See `modules/variable-blur`.
 */
export function VariableBlur(props: ViewProps & { maxBlurRadius: number }) {
  return NativeVariableBlur && <NativeVariableBlur {...props} />;
}
