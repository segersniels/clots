import "expo-sqlite/localStorage/install";

import { makeStore, type ClotsClient } from "@clots/client-runtime";
import { countsInBadge } from "@clots/contracts";
import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import { useRouter } from "expo-router";
import { Linking } from "react-native";

import { useMountEffect } from "@/hooks/use-mount-effect";
import { server } from "@/utils/server";

const STORAGE_KEY = "clots.notifications";

/** Holds whether the operator wants notifications on this phone. They are on until the operator turns them off. */
export const notificationsWanted = makeStore(localStorage.getItem(STORAGE_KEY) !== "off");

/** The bot whose conversation is on the screen, or `undefined` when no conversation is open. */
let openBotId: string | undefined;

/**
 * Marks the conversation of a bot as the one on the screen. It gives the way to end that mark, for
 * when the conversation closes.
 */
export const showOpenBot = (botId: string) => {
  openBotId = botId;

  return () => {
    // A conversation that opened meanwhile keeps its mark.
    if (openBotId === botId) {
      openBotId = undefined;
    }
  };
};

/** The operator sees the change in the open conversation, so only another bot shows a banner in the open app. */
Notifications.setNotificationHandler({
  handleNotification: async (notification) => {
    const isOtherBot = notification.request.content.data?.botId !== openBotId;

    return {
      shouldShowBanner: isOtherBot,
      shouldShowList: isOtherBot,
      shouldPlaySound: isOtherBot,
      shouldSetBadge: true,
    };
  },
});

/** Reads the address that reaches this phone through the Expo push service. */
const readPushToken = async () => {
  const { data: token } = await Notifications.getExpoPushTokenAsync({
    projectId: Constants.expoConfig?.extra?.eas?.projectId,
  });

  return token;
};

/**
 * Gives the server the address that reaches this phone, when the operator wants notifications and
 * the phone allows them. It asks the operator only with `ask`, which is right after they connect
 * to a server or turn notifications on. iOS wants the question at a moment that the operator
 * started, not when the app starts.
 */
export async function registerPhone(client: ClotsClient, ask: boolean) {
  if (!notificationsWanted.get()) {
    return;
  }

  // Android shows its question only when the app has a channel.
  if (process.env.EXPO_OS === "android") {
    await Notifications.setNotificationChannelAsync("default", {
      name: "Bots",
      importance: Notifications.AndroidImportance.HIGH,
    });
  }

  const permission = ask
    ? await Notifications.requestPermissionsAsync()
    : await Notifications.getPermissionsAsync();

  if (permission.granted) {
    await client.registerPushDevice(await readPushToken());

    return;
  }

  // The phone asks only once. After a "no", the operator allows notifications in the settings of the phone.
  if (ask && !permission.canAskAgain) {
    await Linking.openSettings();
  }
}

/**
 * Turns the notifications of this phone on or off and keeps the choice for the next start. Off
 * takes the phone out of the devices of the server, so the server stops sending to it.
 */
export async function setNotificationsWanted(client: ClotsClient, wanted: boolean) {
  localStorage.setItem(STORAGE_KEY, wanted ? "on" : "off");
  notificationsWanted.set(() => wanted);

  if (wanted) {
    await registerPhone(client, true);

    return;
  }

  await unregisterPhone(client);
}

/** Takes this phone out of the notifications of a server, such as one that the operator removes from the phone. */
export async function unregisterPhone(client: ClotsClient) {
  // A phone that never allowed notifications has no address at the server.
  const { granted } = await Notifications.getPermissionsAsync();
  if (granted) {
    await client.unregisterPushDevice(await readPushToken());
  }
}

/** Opens the bot of a notification that the operator tapped. Each tap mounts it again. */
function OpenTappedBot({ botId }: { botId: string }) {
  const router = useRouter();

  useMountEffect(() => {
    // The bot opens over the list, also when another bot or a sheet was open.
    router.dismissTo("/");
    router.push({ pathname: "/bots/[botId]", params: { botId } });
  });

  return null;
}

/**
 * Tells the operator that a bot finished or waits. The server sends the notification, and the open
 * app shows it for each bot except the one on the screen. A tap opens that bot, and the app icon
 * counts the unread bots.
 */
export function BotNotifications() {
  const tapped = Notifications.useLastNotificationResponse();
  const tappedBotId = tapped?.notification.request.content.data?.botId;

  useMountEffect(() => {
    let stopBadge: (() => void) | undefined;

    /** Registers the phone at the server of the app. The operator can change the server, and then the phone registers at the new one. */
    const follow = () => {
      stopBadge?.();
      stopBadge = undefined;
      const client = server.get()?.client;
      if (client === undefined) {
        return;
      }

      // Expo Go on Android and a server from before this call cannot register. The app works without notifications.
      registerPhone(client, false).catch(() => undefined);

      stopBadge = client.bots.subscribe(() => {
        const unread = client.bots.get().filter(countsInBadge).length;
        void Notifications.setBadgeCountAsync(unread);
      });
    };

    follow();
    const stop = server.subscribe(follow);

    return () => {
      stop();
      stopBadge?.();
    };
  });

  if (tapped == null || typeof tappedBotId !== "string") {
    return null;
  }

  return <OpenTappedBot key={tapped.notification.request.identifier} botId={tappedBotId} />;
}
