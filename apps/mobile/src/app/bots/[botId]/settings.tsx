import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useStore } from "@/hooks/use-store";
import { BotSettings } from "@/screens/bot-settings";
import { server } from "@/utils/server";
import { Text } from "@/components/ui/text";

export default function BotSettingsRoute() {
  const router = useRouter();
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
      <Stack.Screen
        options={{
          title: "Settings",
          // A modal closes with "Done", so it has no way back at its start.
          headerBackVisible: false,
          headerRight: () => (
            <Text
              onPress={() => router.back()}
              className="text-[17px] font-semibold text-foreground"
            >
              Done
            </Text>
          ),
        }}
      />
      <BotSettings server={current!} bot={bot} />
    </>
  );
}
