import { setCharacterWindow } from "@clots/character/motion";
import { AccessibilityInfo, AppState } from "react-native";

let reduceMotion = false;
void AccessibilityInfo.isReduceMotionEnabled().then((enabled) => {
  reduceMotion = enabled;
});
AccessibilityInfo.addEventListener("reduceMotionChanged", (enabled) => {
  reduceMotion = enabled;
});

// A phone shows the app or it does not, so the characters never see a visible window without focus.
setCharacterWindow({
  state: () => (AppState.currentState === "active" ? "focused" : "hidden"),
  watch(onChange) {
    const subscription = AppState.addEventListener("change", onChange);

    return () => subscription.remove();
  },
  prefersReducedMotion: () => reduceMotion,
  // A frame here only sets the pose that Skia draws on the UI thread, so the characters can move as smoothly as the screen.
  frameMs: 1000 / 60,
});
