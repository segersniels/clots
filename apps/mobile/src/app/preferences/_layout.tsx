import { Stack } from "expo-router";

import { useCssVariable } from "@/hooks/use-css-variable";

/** Opens the preferences on their list, also when a link opens one of their pages. */
export const unstable_settings = { initialRouteName: "index" };

/**
 * The pages of the preferences sheet: the list, General, Servers, Projects and the folders of one
 * project. They push inside the sheet, and each page draws its own header.
 */
export default function PreferencesLayout() {
  const popover = useCssVariable("--popover");

  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: popover } }} />
  );
}
