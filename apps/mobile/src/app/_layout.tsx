import "@/global.css";

import { useFonts } from "expo-font";
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from "expo-router";
import { useColorScheme } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { KeyboardProvider } from "react-native-keyboard-controller";

import { FONT_FAMILY } from "@/components/ui/text";
import { useCssVariable } from "@/hooks/use-css-variable";

export default function RootLayout() {
  // Expo Go has no fonts of the app, so it loads the font file when the app starts.
  const [fontLoaded, fontError] = useFonts({
    Allo: require("../../assets/fonts/AlloVariable.ttf"),
  });
  const base = useColorScheme() === "dark" ? DarkTheme : DefaultTheme;
  const background = useCssVariable("--background");
  const foreground = useCssVariable("--foreground");
  const border = useCssVariable("--border");

  // The headers and the screens take the colors of the web client, not the gray of the platform.
  const theme = {
    ...base,
    colors: {
      ...base.colors,
      background,
      card: background,
      text: foreground,
      border,
      primary: foreground,
    },
  };

  // The first screen waits for the font, so no text shows in the system font and then changes.
  if (!fontLoaded && fontError === null) {
    return null;
  }

  return (
    <GestureHandlerRootView>
      {/* Without these, the provider pads the window under the status bar, and the header then adds the same room again. */}
      <KeyboardProvider statusBarTranslucent navigationBarTranslucent>
        <ThemeProvider value={theme}>
          <Stack
            screenOptions={{
              headerShadowVisible: false,
              headerBackButtonDisplayMode: "minimal",
              headerTitleStyle: { fontFamily: FONT_FAMILY, fontWeight: "600" },
            }}
          >
            <Stack.Screen
              name="index"
              options={{
                title: "Clots",
                headerTitleAlign: "center",
              }}
            />
            <Stack.Screen name="connect" options={{ title: "Connect" }} />
            {/* The settings are a task that returns the operator to the thread, so they open over it. */}
            <Stack.Screen name="bots/[botId]/settings" options={{ presentation: "modal" }} />
          </Stack>
        </ThemeProvider>
      </KeyboardProvider>
    </GestureHandlerRootView>
  );
}
