import { Stack, useLocalSearchParams } from "expo-router";

import { useStore } from "@/hooks/use-store";
import { Routines } from "@/screens/routines";
import { server } from "@/utils/server";

export default function RoutinesRoute() {
  const { botId } = useLocalSearchParams<{ botId: string }>();
  const current = useStore(server);
  const bots = useStore(current!.client.bots);
  const bot = bots.find((other) => other.id === botId);

  // The bot list is still on its way after a cold start on this route, or the bot was deleted.
  if (bot === undefined) {
    return <Stack.Screen options={{ title: "Routines" }} />;
  }

  return (
    <>
      <Stack.Screen options={{ title: "Routines" }} />
      <Routines server={current!} bot={bot} />
    </>
  );
}
