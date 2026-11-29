import type { Account as ClaudeAccount } from "@clots/contracts";
import { BottomSheet, RNHostView } from "@expo/ui";
import { useRouter } from "expo-router";
import { useEffect, useState, type ReactNode } from "react";
import { Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Chevron } from "@/components/chevron";
import { useCssVariable } from "@/hooks/use-css-variable";
import { useStore } from "@/hooks/use-store";
import type { Server } from "@/utils/server";

import { ServerUpdate } from "./server-update";
import { Usage } from "./usage";
import { Text } from "@/components/ui/text";

/** How often the client asks for the usage. The server asks Claude Code at most once a minute. */
const CHECK_INTERVAL_MS = 60_000;

/** Shows one part of the screen under its heading. */
function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View className="gap-2">
      <Text className="text-sm text-muted-foreground">{title}</Text>
      {children}
    </View>
  );
}

/** Keeps the Claude account of the server with the usage of its plan. */
export function useAccount(client: Server["client"]) {
  const connection = useStore(client.connection);
  const [account, setAccount] = useState<ClaudeAccount>();

  // The client asks again each minute while it is connected. Without a connection, the last numbers stay.
  useEffect(() => {
    if (connection !== "connected") {
      return;
    }

    const request = () => void client.getAccount().then(setAccount, () => undefined);
    request();
    const timer = setInterval(request, CHECK_INTERVAL_MS);

    return () => clearInterval(timer);
  }, [client, connection]);

  return account;
}

/** Shows the Claude account of the server with the limits of its plan, the server of this phone, and the update of the server. */
function Account({
  server: { origin, client },
  account,
  onDismiss,
}: {
  server: Server;
  account: ClaudeAccount | undefined;
  onDismiss: () => void;
}) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const connection = useStore(client.connection);

  return (
    <View className="gap-6 px-5 pt-1" style={{ paddingBottom: insets.bottom + 24 }}>
      <View className="gap-0.5">
        {account === undefined ? (
          <View className="h-5 w-32 rounded-full bg-muted" />
        ) : (
          <>
            <Text numberOfLines={1} className="text-lg font-medium text-foreground">
              {account.name ?? account.email ?? "Claude account"}
            </Text>
            {account.name !== null && account.email !== null && (
              <Text numberOfLines={1} className="text-sm text-muted-foreground">
                {account.email}
              </Text>
            )}
          </>
        )}
        {connection !== "connected" && (
          <Text className="text-sm text-muted-foreground">Connecting…</Text>
        )}
      </View>
      <Section title="Plan">
        <Usage account={account} />
      </Section>
      <Section title="Server">
        <Text className="text-base text-foreground">{origin}</Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            onDismiss();
            router.push("/connect");
          }}
          className="-mx-2.5 h-11 flex-row items-center justify-between rounded-xl px-2.5 active:bg-accent"
        >
          <Text className="text-base text-foreground">Change server</Text>
          <Chevron open={false} />
        </Pressable>
      </Section>
      <Section title="Update">
        <ServerUpdate client={client} />
      </Section>
    </View>
  );
}

/**
 * Shows the account in a sheet over the bot list, as the web client shows it in a menu over the
 * sidebar.
 */
export function AccountSheet({
  server,
  account,
  isPresented,
  onDismiss,
}: {
  server: Server;
  /** The sheet takes its height when it opens, so the account loads before that and not in the sheet. */
  account: ClaudeAccount | undefined;
  isPresented: boolean;
  onDismiss: () => void;
}) {
  const sheetColor = useCssVariable("--popover");

  return (
    <BottomSheet
      isPresented={isPresented}
      onDismiss={onDismiss}
      containerColor={sheetColor}
      contentPadding={0}
    >
      <RNHostView matchContents={{ vertical: true }}>
        <Account server={server} account={account} onDismiss={onDismiss} />
      </RNHostView>
    </BottomSheet>
  );
}
