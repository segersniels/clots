import { Switch as ReactNativeSwitch } from "react-native";

import { useCssVariable } from "@/hooks/use-css-variable";

/**
 * Shrinks the switch of iOS, which is large next to the 15 point text of the rows. The switch of
 * Android is already small.
 */
const IOS_SCALE = process.env.EXPO_OS === "ios" ? 0.8 : 1;

/**
 * Turns one setting on or off, in the colors of the app. The switch of `@expo/ui` takes the colors
 * of the system, which are not those of the app.
 */
export function Switch({
  value,
  onValueChange,
  accessibilityLabel,
  disabled = false,
}: {
  value: boolean;
  onValueChange: (value: boolean) => void;
  accessibilityLabel: string;
  disabled?: boolean;
}) {
  const foreground = useCssVariable("--foreground");
  const input = useCssVariable("--input");
  const background = useCssVariable("--background");

  return (
    <ReactNativeSwitch
      value={value}
      onValueChange={onValueChange}
      accessibilityLabel={accessibilityLabel}
      disabled={disabled}
      // The slop scales with the switch, so 28 + 14 + 14 points at 0.8 gives a tap target of about 45 points.
      hitSlop={{ top: 14, bottom: 14 }}
      // The switch of iOS aligns itself to the top of its row, so it takes the alignment of the row back.
      style={{
        alignSelf: "auto",
        opacity: disabled ? 0.5 : 1,
        // The switch shrinks toward its right edge, so it stays in line with the edge of its row.
        transform: [{ scale: IOS_SCALE }],
        transformOrigin: "right",
      }}
      trackColor={{ true: foreground, false: input }}
      thumbColor={background}
      ios_backgroundColor={input}
    />
  );
}
