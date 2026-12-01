import { makeStore } from "@clots/client-runtime";
import { AppState } from "react-native";

/** Follows whether the app is on the screen. A locked phone and another app in front take it off. */
export const appFocused = makeStore(AppState.currentState === "active", (set) => {
  const readFocus = () => set(() => AppState.currentState === "active");
  const subscription = AppState.addEventListener("change", readFocus);
  readFocus();

  return () => subscription.remove();
});
