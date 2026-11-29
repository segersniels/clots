import { Stack, useLocalSearchParams } from "expo-router";

import { ScrollView } from "react-native";

import { useStore } from "@/hooks/use-store";
import { BotInstructions } from "@/screens/bot-settings/bot-instructions";
import { server } from "@/utils/server";

export default function BotInstructionsRoute() {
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
      <Stack.Screen options={{ title: "Instructions" }} />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        keyboardDismissMode="interactive"
        className="bg-background"
        contentContainerClassName="p-4"
      >
        <BotInstructions key={bot.id} client={current!.client} bot={bot} />
      </ScrollView>
    </>
  );
}
