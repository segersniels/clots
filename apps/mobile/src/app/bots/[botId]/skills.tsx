import { Stack, useLocalSearchParams } from "expo-router";

import { useStore } from "@/hooks/use-store";
import { BotSkills } from "@/screens/bot-skills";
import { server } from "@/utils/server";

export default function BotSkillsRoute() {
  const { botId } = useLocalSearchParams<{ botId: string }>();
  const current = useStore(server);
  const bots = useStore(current!.client.bots);
  const bot = bots.find((other) => other.id === botId);

  // The bot list is still on its way after a cold start on this route, or the bot was deleted.
  if (bot === undefined) {
    return <Stack.Screen options={{ title: "Skills" }} />;
  }

  return (
    <>
      <Stack.Screen options={{ title: "Skills" }} />
      <BotSkills server={current!} bot={bot} />
    </>
  );
}
