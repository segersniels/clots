import "expo-sqlite/localStorage/install";

import { makeStore } from "@clots/client-runtime";
import { Appearance } from "react-native";

/** The look that the operator chose for this phone. "system" follows the setting of the phone. */
export type Theme = "system" | "light" | "dark";

const STORAGE_KEY = "clots.theme";

const apply = (chosen: Theme) =>
  Appearance.setColorScheme(chosen === "system" ? "unspecified" : chosen);

const saved = (localStorage.getItem(STORAGE_KEY) as Theme | null) ?? "system";
apply(saved);

/** Holds the theme of this phone. */
export const theme = makeStore<Theme>(saved);

/** Changes the theme and keeps it for the next start. */
export const setTheme = (chosen: Theme) => {
  localStorage.setItem(STORAGE_KEY, chosen);
  theme.set(() => chosen);
  apply(chosen);
};
