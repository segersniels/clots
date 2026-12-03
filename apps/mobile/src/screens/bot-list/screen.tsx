import { Link, Stack } from "expo-router";
import { Pressable, View } from "react-native";
import Animated, { FadeIn, FadeOut, ReduceMotion } from "react-native-reanimated";

import { useAccount } from "@/screens/account";
import { UsageGauge } from "@/screens/account/usage-gauge";
import { TopFade } from "@/components/ui/scroll-fade";
import { Spinner } from "@/components/ui/spinner";
import { useCssVariable } from "@/hooks/use-css-variable";
import { useStore } from "@/hooks/use-store";
import type { Server } from "@/utils/server";

import { HeaderActions } from "./header-actions";
import { BotList } from "./index";

/** Brings the reconnect spinner in after a moment, so a fast connection shows nothing. */
const RECONNECT_IN = FadeIn.duration(200).delay(400).reduceMotion(ReduceMotion.System);

/** Takes the reconnect spinner out once the server answers. */
const RECONNECT_OUT = FadeOut.duration(150).reduceMotion(ReduceMotion.System);

/** Shows a spinner while the app has no connection to its first server and tries again. */
function ReconnectIndicator() {
  const muted = useCssVariable("--muted-foreground");

  return (
    <Animated.View
      entering={RECONNECT_IN}
      exiting={RECONNECT_OUT}
      accessible
      accessibilityLabel="Connecting"
    >
      <Spinner size={16} color={muted} />
    </Animated.View>
  );
}

/** Shows the home of the app: the bot list under a header with the account, search and "new". */
export function BotListScreen({ server }: { server: Server }) {
  const account = useAccount(server.client);
  const reconnecting = useStore(server.client.connection) !== "connected";
  const accountButton = (
    <Link href="/account" asChild>
      <Pressable accessibilityRole="button" accessibilityLabel="Account" hitSlop={6}>
        <UsageGauge account={account} />
      </Pressable>
    </Link>
  );

  return (
    <>
      {process.env.EXPO_OS === "ios" ? (
        // The glass of iOS takes all of a custom header view, so the spinner is an item of its own without glass.
        <Stack.Toolbar placement="left">
          <Stack.Toolbar.View>{accountButton}</Stack.Toolbar.View>
          <Stack.Toolbar.View hidden={!reconnecting} hidesSharedBackground>
            <ReconnectIndicator />
          </Stack.Toolbar.View>
        </Stack.Toolbar>
      ) : (
        <Stack.Screen
          options={{
            headerLeft: () => (
              <View className="flex-row items-center gap-2.5">
                {accountButton}
                {reconnecting && <ReconnectIndicator />}
              </View>
            ),
          }}
        />
      )}
      <HeaderActions />
      <BotList server={server} />
      <TopFade />
    </>
  );
}
