import * as Notifications from "expo-notifications";
import { Bell, BellOff, Inbox as InboxIcon } from "lucide-react-native";
import { useState } from "react";
import { AppState, Linking, Pressable, View } from "react-native";

import { notificationsWanted, setNotificationsWanted } from "@/components/bot-notifications";
import { SheetRow, SheetRowLabel, SheetRows } from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { Text } from "@/components/ui/text";
import { useCssVariable } from "@/hooks/use-css-variable";
import { useMountEffect } from "@/hooks/use-mount-effect";
import { useStore } from "@/hooks/use-store";
import { inboxEnabled, setInboxEnabled } from "@/utils/inbox";
import type { Server } from "@/utils/server";

import { Servers } from "./servers";

/**
 * Shows the preferences of this phone in a sheet over the account, as the desktop app shows them in
 * a dialog: the notifications, the inbox view, then the servers and the pairs of servers whose bots work together.
 */
export function Preferences({ server: { client } }: { server: Server }) {
  const wanted = useStore(notificationsWanted);
  const inbox = useStore(inboxEnabled);
  // The permission of the phone is unknown until the first read, so the row does not show a block for a moment.
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const mutedForeground = useCssVariable("--muted-foreground");

  const readAllowed = async () => {
    const { granted } = await Notifications.getPermissionsAsync();
    setAllowed(granted);
  };

  // The operator can allow the notifications in the settings of the phone, so the row reads the permission again on the way back.
  useMountEffect(() => {
    void readAllowed();
    const subscription = AppState.addEventListener(
      "change",
      (state) => state === "active" && void readAllowed(),
    );

    return () => subscription.remove();
  });

  // Notifications that the operator wants but the phone does not allow need the settings of the phone.
  const blocked = wanted && allowed === false;
  const Icon = blocked ? BellOff : Bell;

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
        <Icon size={18} color={mutedForeground} />
        <View className="flex-1">
          <SheetRowLabel>Notifications</SheetRowLabel>
          {blocked ? (
            // The line is the target, so a tap on the small link still reaches 44 points.
            <Pressable
              accessibilityRole="link"
              accessibilityHint="Opens the settings of this phone"
              onPress={() => void Linking.openSettings()}
              hitSlop={{ top: 13, bottom: 13 }}
              className="self-start"
            >
              <Text className="text-[13px] text-muted-foreground">
                Blocked by your phone.{" "}
                <Text className="font-medium text-foreground underline">Open settings</Text>
              </Text>
            </Pressable>
          ) : (
            <Text className="text-[13px] text-muted-foreground">
              Show a notification when a bot needs you.
            </Text>
          )}
        </View>
        <View className="ml-auto">
          <Switch
            accessibilityLabel="Notifications"
            value={wanted}
            onValueChange={(on) => void turnNotifications(on)}
          />
        </View>
      </SheetRow>
      <SheetRow>
        <InboxIcon size={18} color={mutedForeground} />
        <View className="flex-1">
          <SheetRowLabel>Inbox</SheetRowLabel>
          <Text className="text-[13px] text-muted-foreground">
            Sort the list by what needs you.
          </Text>
        </View>
        <View className="ml-auto">
          <Switch accessibilityLabel="Inbox" value={inbox} onValueChange={setInboxEnabled} />
        </View>
      </SheetRow>
      <Servers client={client} />
    </SheetRows>
  );
}
