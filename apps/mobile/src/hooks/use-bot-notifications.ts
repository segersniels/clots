import type { ClotsClient } from "@clots/client-runtime";
import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import { useRouter } from "expo-router";
import { useEffect } from "react";

import { useStore } from "@/hooks/use-store";
import { server } from "@/utils/server";

/** The operator sees a bot finish in the open app, so a notification shows only while the app is away. */
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: false,
    shouldShowList: false,
    shouldPlaySound: false,
    shouldSetBadge: true,
  }),
});

/**
 * Gives the server the address that reaches this phone, when the operator allows notifications.
 * It asks the operator only with `ask`, which is right after they connect to a server. iOS wants
 * the question at a moment that the operator started, not when the app starts.
 */
export async function registerPhone(client: ClotsClient, ask: boolean) {
  // Android shows its question only when the app has a channel.
  if (process.env.EXPO_OS === "android") {
    await Notifications.setNotificationChannelAsync("default", {
      name: "Bots",
      importance: Notifications.AndroidImportance.HIGH,
    });
  }

  const { granted } = ask
    ? await Notifications.requestPermissionsAsync()
    : await Notifications.getPermissionsAsync();

  if (!granted) {
    return;
  }

  const { data: token } = await Notifications.getExpoPushTokenAsync({
    projectId: Constants.expoConfig?.extra?.eas?.projectId,
  });
  await client.registerPushDevice(token);
}

/**
 * Tells the operator that a bot finished while the app is away, as the desktop app does. The server
 * sends the notification. A tap opens that bot, and the app icon counts the unread bots.
 */
export function useBotNotifications() {
  const router = useRouter();
  const client = useStore(server)?.client;
  const tapped = Notifications.useLastNotificationResponse();
  const tappedBotId = tapped?.notification.request.content.data?.botId;

  useEffect(() => {
    if (client === undefined) {
      return;
    }

    // Expo Go on Android and a server from before this call cannot register. The app works without notifications.
    registerPhone(client, false).catch(() => undefined);

    return client.bots.subscribe(() => {
      const unread = client.bots.get().filter((bot) => bot.unread).length;
      void Notifications.setBadgeCountAsync(unread);
    });
  }, [client]);

  useEffect(() => {
    if (typeof tappedBotId !== "string") {
      return;
    }

    // The bot opens over the list, also when another bot or a sheet was open.
    router.dismissTo("/");
    router.push({ pathname: "/bots/[botId]", params: { botId: tappedBotId } });
  }, [router, tappedBotId]);
}
