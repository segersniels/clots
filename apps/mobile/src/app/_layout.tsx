import "@/global.css";
import "@/utils/theme";

import { useFonts } from "expo-font";
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from "expo-router";
import { useColorScheme } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { KeyboardProvider } from "react-native-keyboard-controller";

import { FORM_SHEET_OPTIONS, SHEET_OPTIONS } from "@/components/ui/sheet";
import {
  BOLD_FONT_FAMILY,
  FONT_FAMILY,
  MEDIUM_FONT_FAMILY,
  SEMIBOLD_FONT_FAMILY,
} from "@/components/ui/text";
import { BotNotifications } from "@/components/bot-notifications";
import { useCssVariable } from "@/hooks/use-css-variable";
import { useMountEffect } from "@/hooks/use-mount-effect";
import { useStatusBarStyle } from "@/hooks/use-status-bar-style";
import { ThreadBackButton, ThreadTitle } from "@/screens/thread/thread-header";
import { hideSplashWhenReady } from "@/utils/splash";

/** Hides the splash once the first screen can draw, which is after the font has loaded. */
function SplashGate() {
  useMountEffect(hideSplashWhenReady);

  return null;
}

export default function RootLayout() {
  // Expo Go has no fonts of the app, and no build has the fonts of a single weight, so the app loads the files when it starts.
  const [fontLoaded, fontError] = useFonts({
    Allo: require("../../assets/fonts/AlloVariable.ttf"),
    [MEDIUM_FONT_FAMILY]: require("../../assets/fonts/AlloMedium.ttf"),
    [SEMIBOLD_FONT_FAMILY]: require("../../assets/fonts/AlloSemiBold.ttf"),
    [BOLD_FONT_FAMILY]: require("../../assets/fonts/AlloBold.ttf"),
  });
  const base = useColorScheme() === "dark" ? DarkTheme : DefaultTheme;
  const statusBarStyle = useStatusBarStyle();
  const background = useCssVariable("--background");
  const foreground = useCssVariable("--foreground");
  const border = useCssVariable("--border");
  const popover = useCssVariable("--popover");

  // The color is on the sheet and not on its content, so it reaches the edges and the corners of the sheet.
  const sheet = { ...SHEET_OPTIONS, contentStyle: { backgroundColor: popover } };
  const formSheet = { ...FORM_SHEET_OPTIONS, contentStyle: { backgroundColor: popover } };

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
              ...statusBarStyle,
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
            <Stack.Screen name="connect" options={{ title: "" }} />
            <Stack.Screen
              name="bots/[botId]"
              // The header has its title before the thread opens. A title that the thread sets later can stay away on iOS.
              options={({ route }) => ({
                title: "",
                headerTitleAlign: "center",
                // The messages scroll behind the header. iOS does that already, and an explicit `false` there breaks it.
                ...(process.env.EXPO_OS === "android" && {
                  headerTransparent: true,
                  headerLeft: () => <ThreadBackButton />,
                }),
                headerTitle: () => (
                  <ThreadTitle botId={(route.params as { botId: string }).botId} />
                ),
              })}
            />
            {/* Search is a task of its own, so it comes up over the list and a swipe down closes it. */}
            <Stack.Screen
              name="search"
              // On iOS, the screen draws its own header with a glass search field.
              options={{ presentation: "modal", headerShown: process.env.EXPO_OS !== "ios" }}
            />
            <Stack.Screen
              name="account"
              // The sheet is as high as its rows, and it takes a new height when the plan unfolds.
              options={{ ...sheet, sheetAllowedDetents: "fitToContents" }}
            />
            <Stack.Screen
              name="preferences"
              // The pages of the sheet push inside it, so it cannot fit each page. A long page drags up.
              options={{ ...sheet, sheetAllowedDetents: [0.6, 1] }}
            />
            <Stack.Screen name="bots/[botId]/details" options={sheet} />
            <Stack.Screen
              name="bots/[botId]/tasks"
              options={{ ...sheet, sheetAllowedDetents: "fitToContents" }}
            />
            {/**
             * The review of a pull request fills the screen, with its own pages inside. The sheet of
             * Android takes every swipe down in a page that scrolls, so there it is a full screen.
             */}
            <Stack.Screen
              name="bots/[botId]/pr"
              options={{ ...formSheet, sheetAllowedDetents: [1] }}
            />
            <Stack.Screen
              name="bots/[botId]/pr-review"
              options={{ ...sheet, sheetAllowedDetents: "fitToContents" }}
            />
            <Stack.Screen
              name="bots/[botId]/pr-reviewer"
              options={{ ...sheet, sheetAllowedDetents: "fitToContents" }}
            />
            <Stack.Screen name="new-bot" options={formSheet} />
            <Stack.Screen name="bots/[botId]/instructions" options={formSheet} />
            <Stack.Screen name="bots/[botId]/skill" options={formSheet} />
            <Stack.Screen name="bots/[botId]/routine" options={formSheet} />
          </Stack>
          <BotNotifications />
          <SplashGate />
        </ThemeProvider>
      </KeyboardProvider>
    </GestureHandlerRootView>
  );
}
