import { Stack, useLocalSearchParams } from "expo-router";

import { useStore } from "@/hooks/use-store";
import { Browser } from "@/screens/browser";
import { server } from "@/utils/server";

export default function BrowserRoute() {
  const { botId } = useLocalSearchParams<{ botId: string }>();
  const current = useStore(server);
  const bots = useStore(current!.client.bots);
  const bot = bots.find((other) => other.id === botId);

  // The bot list is still on its way after a cold start on this route, or the bot was deleted.
  if (bot === undefined) {
    return <Stack.Screen options={{ title: "" }} />;
  }

  return (
    <>
      <Stack.Screen options={{ title: `${bot.name}'s screen` }} />
      <Browser server={current!} bot={bot} />
    </>
  );
}
