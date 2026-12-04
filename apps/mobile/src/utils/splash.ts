import * as SplashScreen from "expo-splash-screen";

import { server } from "@/utils/server";

/**
 * Caps the wait for the servers at 2 seconds after the start, so a slow server shows the stored bots
 * and "Connecting…" instead of an endless splash.
 */
const SPLASH_DEADLINE = Date.now() + 2000;

void SplashScreen.preventAutoHideAsync();

// A short fade softens the change to the first screen. A fade changes only the opacity, so it also suits reduced motion. Android ignores the option.
SplashScreen.setOptions({ duration: 200, fade: true });

/**
 * Hides the splash when the app is usable: at once when no server is saved yet, else when every
 * server connected or at the deadline.
 */
export const hideSplashWhenReady = () => {
  const list = server.get()?.client.list;
  const allConnected = () => list?.get().every((each) => each.state === "connected") === true;
  if (list === undefined || allConnected()) {
    SplashScreen.hide();

    return;
  }

  const hide = () => {
    clearTimeout(deadline);
    stopListening();
    SplashScreen.hide();
  };
  const deadline = setTimeout(hide, SPLASH_DEADLINE - Date.now());
  const stopListening = list.subscribe(() => {
    if (allConnected()) {
      hide();
    }
  });
};
