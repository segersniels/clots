import * as Notifications from "expo-notifications";
import { useRouter } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import {
  ArrowUpRight,
  Bell,
  BellOff,
  ChevronRight,
  Folder,
  Server as ServerIcon,
  ShieldCheck,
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
import type { Server } from "@/utils/server";
import { translucent } from "@/utils/translucent";

/** The App Store asks for a link to the privacy policy inside the app. */
const PRIVACY_POLICY = "https://www.clots.app/privacy";

/** One page of the preferences: its icon, its name and its route inside the sheet. */
const PAGES: ReadonlyArray<{
  icon: LucideIcon;
  label: string;
  href: "/preferences/servers" | "/preferences/projects";
}> = [
  { icon: ServerIcon, label: "Servers", href: "/preferences/servers" },
  { icon: Folder, label: "Projects", href: "/preferences/projects" },
];

/**
 * Shows the preferences of this phone: the notifications, then the pages for
 * the servers and the projects, and the privacy policy. Each page opens inside this sheet, and the
 * policy opens in the browser of the app.
 */
export function Preferences({ server: { client } }: { server: Server }) {
  const router = useRouter();
  const wanted = useStore(notificationsWanted);
  // The permission of the phone is unknown until the first read, so the row does not show a block for a moment.
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const mutedForeground = useCssVariable("--muted-foreground");
  const foreground = useCssVariable("--foreground");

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
      <View
        className="mx-2.5 my-1 h-px"
        style={{ backgroundColor: translucent(foreground, 0.07) }}
      />
      {PAGES.map(({ icon: PageIcon, label, href }) => (
        <SheetRow key={href} onPress={() => router.push(href)}>
          <PageIcon size={18} color={mutedForeground} />
          <SheetRowLabel>{label}</SheetRowLabel>
          <View className="-mr-1 ml-auto">
            <ChevronRight size={18} color={mutedForeground} />
          </View>
        </SheetRow>
      ))}
      <SheetRow onPress={() => void WebBrowser.openBrowserAsync(PRIVACY_POLICY)}>
        <ShieldCheck size={18} color={mutedForeground} />
        <SheetRowLabel>Privacy policy</SheetRowLabel>
        <View className="-mr-1 ml-auto">
          <ArrowUpRight size={18} color={mutedForeground} />
        </View>
      </SheetRow>
    </SheetRows>
  );
}
