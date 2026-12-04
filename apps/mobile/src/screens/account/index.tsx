import type { Account as ClaudeAccount } from "@clots/contracts";
import { useRouter } from "expo-router";
import { ChevronRight, Contrast, Settings } from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";

import { SheetRow, SheetRowLabel, SheetRows } from "@/components/ui/sheet";
import { Text } from "@/components/ui/text";
import { useCssVariable } from "@/hooks/use-css-variable";
import { useMountEffect } from "@/hooks/use-mount-effect";
import { useStore } from "@/hooks/use-store";
import type { Server } from "@/utils/server";
import { translucent } from "@/utils/translucent";

import { ServerUpdate } from "./server-update";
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
 * sidebar: the Claude account of the server, its plan, the theme, the preferences of this phone, and
 * the update of each server that has one.
 */
export function Account({ server: { client } }: { server: Server }) {
  const account = useAccount(client);
  const connection = useStore(client.connection);
  const servers = useStore(client.list);
  const router = useRouter();
  const foreground = useCssVariable("--foreground");
  const mutedForeground = useCssVariable("--muted-foreground");
  let secondLine = account?.name == null ? null : account.email;
  if (connection !== "connected") {
    secondLine = "Connecting…";
  }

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
        <Contrast size={18} color={mutedForeground} />
        <SheetRowLabel>Theme</SheetRowLabel>
        <View className="ml-auto">
          <ThemeToggle />
        </View>
      </SheetRow>
      <SheetRow onPress={() => router.push("/preferences")}>
        <Settings size={18} color={mutedForeground} />
        <SheetRowLabel>Preferences</SheetRowLabel>
        <View className="-mr-1 ml-auto">
          <ChevronRight size={18} color={mutedForeground} />
        </View>
      </SheetRow>
      {/* Each server keeps its row while it is away, so a restart for an update does not remove the row. */}
      {servers.map((appServer) => (
        <ServerUpdate
          key={appServer.key}
          name={appServer.name}
          client={client.clientOf(appServer.key)}
        />
      ))}
    </SheetRows>
  );
}
