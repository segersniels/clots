import type { Account as ClaudeAccount } from "@clots/contracts";
import { useRouter } from "expo-router";
import * as Notifications from "expo-notifications";
import { Bell, ChevronRight, Contrast, Server as ServerIcon } from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";

import { notificationsWanted, setNotificationsWanted } from "@/components/bot-notifications";
import { SheetRow, SheetRowLabel, SheetRowValue, SheetRows } from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { Text } from "@/components/ui/text";
import { useCssVariable } from "@/hooks/use-css-variable";
import { useMountEffect } from "@/hooks/use-mount-effect";
import { useStore } from "@/hooks/use-store";
import type { Server } from "@/utils/server";
import { translucent } from "@/utils/translucent";

import { ServerUpdate } from "./server-update";
import { Servers } from "./servers";
import { ThemeToggle } from "./theme-toggle";
import { PlanRow } from "./usage";

/** How often the client asks for the usage. The server asks Claude Code at most once a minute. */
const CHECK_INTERVAL_MS = 60_000;

/** Keeps the Claude account of the server with the usage of its plan. */
export function useAccount(client: Server["client"]) {
  const [account, setAccount] = useState<ClaudeAccount>();

  // The client asks again each minute while it is connected. Without a connection, the last numbers stay.
  useMountEffect(() => {
    let connected = false;
    let timer: ReturnType<typeof setInterval> | undefined;
    const request = () => void client.getAccount().then(setAccount, () => undefined);

    const follow = () => {
      const now = client.connection.get() === "connected";
      if (now === connected) {
        return;
      }

      connected = now;
      clearInterval(timer);
      if (!connected) {
        return;
      }

      request();
      timer = setInterval(request, CHECK_INTERVAL_MS);
    };

    follow();
    const stop = client.connection.subscribe(follow);

    return () => {
      stop();
      clearInterval(timer);
    };
  });

  return account;
}

/**
 * Shows the account in a sheet over the bot list, as the web client shows it in a menu over the
 * sidebar: the Claude account of the server, its plan, the theme and the server of this phone, and
 * the update of the server when one exists.
 */
export function Account({ server: { origin, client } }: { server: Server }) {
  const router = useRouter();
  const account = useAccount(client);
  const connection = useStore(client.connection);
  const wanted = useStore(notificationsWanted);
  const [allowed, setAllowed] = useState(false);
  const foreground = useCssVariable("--foreground");
  const mutedForeground = useCssVariable("--muted-foreground");
  let secondLine = account?.name == null ? null : account.email;
  if (connection !== "connected") {
    secondLine = "Connecting…";
  }

  const readAllowed = async () => {
    const { granted } = await Notifications.getPermissionsAsync();
    setAllowed(granted);
  };

  useMountEffect(() => void readAllowed());

  const turnNotifications = async (on: boolean) => {
    // A server from before this switch cannot take the phone out. The choice stays on the phone.
    await setNotificationsWanted(client, on).catch(() => undefined);
    await readAllowed();
  };

  return (
    <SheetRows>
      <View className="px-2.5 pt-1.5 pb-2">
        {account === undefined ? (
          <View className="my-[3px] h-4 w-32 rounded-full bg-muted" />
        ) : (
          <Text numberOfLines={1} className="text-base leading-[22px] font-medium text-foreground">
            {account.name ?? account.email ?? "Claude account"}
          </Text>
        )}
        {secondLine !== null && (
          <Text numberOfLines={1} className="text-sm leading-5 text-muted-foreground">
            {secondLine}
          </Text>
        )}
      </View>
      <View
        className="mx-2.5 mb-1 h-px"
        style={{ backgroundColor: translucent(foreground, 0.07) }}
      />

      <PlanRow account={account} />
      <SheetRow>
        <Bell size={18} color={mutedForeground} />
        <SheetRowLabel>Notifications</SheetRowLabel>
        <View className="ml-auto">
          <Switch
            accessibilityLabel="Notifications"
            // The switch is on only when the phone also allows the notifications.
            value={wanted && allowed}
            onValueChange={(on) => void turnNotifications(on)}
          />
        </View>
      </SheetRow>
      <SheetRow>
        <Contrast size={18} color={mutedForeground} />
        <SheetRowLabel>Theme</SheetRowLabel>
        <View className="ml-auto">
          <ThemeToggle />
        </View>
      </SheetRow>
      <SheetRow
        onPress={() => {
          // The sheet closes, and the screen that changes the server opens over the bot list.
          router.back();
          router.push("/connect");
        }}
      >
        <ServerIcon size={18} color={mutedForeground} />
        <SheetRowLabel>Server</SheetRowLabel>
        <SheetRowValue>{origin.replace(/^https?:\/\//, "")}</SheetRowValue>
        <View className="-mr-1">
          <ChevronRight size={18} color={mutedForeground} />
        </View>
      </SheetRow>
      <ServerUpdate client={client} />
      <Servers client={client} />
    </SheetRows>
  );
}
