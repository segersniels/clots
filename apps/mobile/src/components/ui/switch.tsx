import { Switch as ReactNativeSwitch } from "react-native";

import { useCssVariable } from "@/hooks/use-css-variable";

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
      style={disabled ? { opacity: 0.5 } : undefined}
      trackColor={{ true: foreground, false: input }}
      thumbColor={background}
      ios_backgroundColor={input}
    />
  );
}
