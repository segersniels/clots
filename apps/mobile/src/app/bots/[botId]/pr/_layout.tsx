import { Stack } from "expo-router";

import { useCssVariable } from "@/hooks/use-css-variable";
import { useStatusBarStyle } from "@/hooks/use-status-bar-style";

/** Opens the review sheet on its first page, also when a link opens a file in it. */
export const unstable_settings = { initialRouteName: "index" };

/**
 * The pages of the review sheet: the overview, a file and the conversation. They push inside the
 * sheet, and each page draws its own header.
 */
export default function PullRequestLayout() {
  const popover = useCssVariable("--popover");

  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: popover } }} />
  );
}
