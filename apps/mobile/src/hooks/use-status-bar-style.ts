import { useColorScheme } from "react-native";

/**
 * Gives the status bar style of a native stack: dark icons on a light screen and light icons on a
 * dark one. On Android a stack screen sets white icons unless it gets a style, and a light screen
 * hides them. iOS follows the color scheme by itself, so there it stays unset.
 */
export function useStatusBarStyle() {
  const dark = useColorScheme() === "dark";

  if (process.env.EXPO_OS !== "android") {
    return {};
  }

  return { statusBarStyle: dark ? "light" : "dark" } as const;
}
