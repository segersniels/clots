import { useLocalSearchParams } from "expo-router";

import { LeaveMissingBot } from "@/components/leave-missing-bot";
import { useStore } from "@/hooks/use-store";
import { Thread } from "@/screens/thread";
import { server } from "@/utils/server";

export default function ThreadRoute() {
  const { botId } = useLocalSearchParams<{ botId: string }>();
  const current = useStore(server);
  const bots = useStore(current!.client.bots);
  const bot = bots.find((other) => other.id === botId);

  // The bot is gone, for example deleted on another device, so the app goes home.
  if (bots.length > 0 && bot === undefined) {
    return <LeaveMissingBot />;
  }

  // The bot list is still on its way after a cold start on this route.
  if (bot === undefined) {
    return null;
  }

  return <Thread key={`${current!.origin}:${bot.id}`} server={current!} bot={bot} />;
}
