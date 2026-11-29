import { Stack } from "expo-router";
import { useState } from "react";
import { Pressable } from "react-native";

import { AccountSheet, useAccount } from "@/screens/account";
import { UsageGauge } from "@/screens/account/usage-gauge";
import type { Server } from "@/utils/server";

import { HeaderActions } from "./header-actions";
import { BotList } from "./index";

/** Shows the home of the app: the bot list under a header with the account, search and "new". */
export function BotListScreen({ server }: { server: Server }) {
  const [accountOpen, setAccountOpen] = useState(false);
  const account = useAccount(server.client);

  return (
    <>
      <Stack.Screen
        options={{
          headerLeft: () => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Account"
              hitSlop={6}
              onPress={() => setAccountOpen(true)}
            >
              <UsageGauge account={account} />
            </Pressable>
          ),
          headerRight: () => <HeaderActions />,
        }}
      />
      <BotList server={server} />
      <AccountSheet
        server={server}
        account={account}
        isPresented={accountOpen}
        onDismiss={() => setAccountOpen(false)}
      />
    </>
  );
}
