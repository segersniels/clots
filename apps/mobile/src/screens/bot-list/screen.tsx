import { Link, Stack } from "expo-router";
import { Pressable } from "react-native";

import { useAccount } from "@/screens/account";
import { UsageGauge } from "@/screens/account/usage-gauge";
import { TopFade } from "@/components/ui/scroll-fade";
import type { Server } from "@/utils/server";

import { HeaderActions } from "./header-actions";
import { BotList } from "./index";

/** Shows the home of the app: the bot list under a header with the account, search and "new". */
export function BotListScreen({ server }: { server: Server }) {
  const account = useAccount(server.client);

  return (
    <>
      <Stack.Screen
        options={{
          headerLeft: () => (
            <Link href="/account" asChild>
              <Pressable accessibilityRole="button" accessibilityLabel="Account" hitSlop={6}>
                <UsageGauge account={account} />
              </Pressable>
            </Link>
          ),
        }}
      />
      <HeaderActions />
      <BotList server={server} />
      <TopFade />
    </>
  );
}
