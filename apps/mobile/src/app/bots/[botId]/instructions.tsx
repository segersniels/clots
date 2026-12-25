import { useLocalSearchParams } from "expo-router";

import { useStore } from "@/hooks/use-store";
import { InstructionsForm } from "@/screens/bot-details/instructions-form";
import { server } from "@/utils/server";

export default function InstructionsRoute() {
  const { botId } = useLocalSearchParams<{ botId: string }>();
  const current = useStore(server);
  const bots = useStore(current!.client.bots);
  const bot = bots.find((other) => other.id === botId);

  // The bot list is still on its way after a cold start on this route, or the bot was deleted.
  if (bot === undefined) {
    return null;
  }

  return <InstructionsForm client={current!.client} bot={bot} />;
}
