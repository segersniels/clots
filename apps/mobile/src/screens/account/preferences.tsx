import * as Notifications from "expo-notifications";
import { useRouter } from "expo-router";
import {
  Bell,
  BellOff,
  ChevronRight,
  Folder,
  Inbox as InboxIcon,
  Server as ServerIcon,
  SlidersHorizontal,
  type LucideIcon,
} from "lucide-react-native";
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

import { PreferencesPage } from "./page-header";

/** One page of the preferences: its icon, its name and its route inside the sheet. */
const PAGES: ReadonlyArray<{
  icon: LucideIcon;
  label: string;
  href: "/preferences/general" | "/preferences/servers" | "/preferences/projects";
}> = [
  { icon: SlidersHorizontal, label: "General", href: "/preferences/general" },
  { icon: ServerIcon, label: "Servers", href: "/preferences/servers" },
  { icon: Folder, label: "Projects", href: "/preferences/projects" },
];

/**
 * Lists the pages of the preferences of this phone, the same pages as the sidebar of the desktop
 * preferences. Each page opens inside this sheet.
 */
export function Preferences() {
  const router = useRouter();
  const mutedForeground = useCssVariable("--muted-foreground");

  return (
    <SheetRows>
      <Text className="px-2.5 pt-1.5 pb-2 text-base leading-[22px] font-medium text-foreground">
        Preferences
      </Text>
      {PAGES.map(({ icon: Icon, label, href }) => (
        <SheetRow key={href} onPress={() => router.push(href)}>
          <Icon size={18} color={mutedForeground} />
          <SheetRowLabel>{label}</SheetRowLabel>
          <View className="-mr-1 ml-auto">
            <ChevronRight size={18} color={mutedForeground} />
          </View>
        </SheetRow>
      ))}
    </SheetRows>
  );
}

/** Shows the general preferences of this phone: the notifications and the inbox view. */
export function General({ server: { client } }: { server: Server }) {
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
    <PreferencesPage title="General">
      <SheetRows>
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
      </SheetRows>
    </PreferencesPage>
  );
}
