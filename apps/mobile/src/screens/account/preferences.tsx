import * as Notifications from "expo-notifications";
import { Bell } from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";

import { notificationsWanted, setNotificationsWanted } from "@/components/bot-notifications";
import { SheetRow, SheetRowLabel, SheetRows } from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { Text } from "@/components/ui/text";
import { useCssVariable } from "@/hooks/use-css-variable";
import { useMountEffect } from "@/hooks/use-mount-effect";
import { useStore } from "@/hooks/use-store";
import type { Server } from "@/utils/server";

import { Servers } from "./servers";

/**
 * Shows the preferences of this phone in a sheet over the account, as the desktop app shows them in
 * a dialog: the notifications, then the servers and the pairs of servers whose bots work together.
 */
export function Preferences({ server: { client } }: { server: Server }) {
  const wanted = useStore(notificationsWanted);
  const [allowed, setAllowed] = useState(false);
  const mutedForeground = useCssVariable("--muted-foreground");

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
      <Text className="px-2.5 pt-1.5 pb-2 text-base leading-[22px] font-medium text-foreground">
        Preferences
      </Text>
      <SheetRow>
        <Bell size={18} color={mutedForeground} />
        <View className="flex-1">
          <SheetRowLabel>Notifications</SheetRowLabel>
          <Text className="text-[13px] text-muted-foreground">
            Show a notification when a bot needs you.
          </Text>
        </View>
        <View className="ml-auto">
          <Switch
            accessibilityLabel="Notifications"
            // The switch is on only when the phone also allows the notifications.
            value={wanted && allowed}
            onValueChange={(on) => void turnNotifications(on)}
          />
        </View>
      </SheetRow>
      <Servers client={client} />
    </SheetRows>
  );
}
