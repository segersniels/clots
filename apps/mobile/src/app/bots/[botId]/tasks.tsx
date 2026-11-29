import { useLocalSearchParams } from "expo-router";

import { useStore } from "@/hooks/use-store";
import { TasksSheet } from "@/screens/thread/tasks-sheet";
import { server } from "@/utils/server";

export default function TasksRoute() {
  const { botId } = useLocalSearchParams<{ botId: string }>();
  const current = useStore(server);
  const bots = useStore(current!.client.bots);
  const bot = bots.find((other) => other.id === botId);

  // The thread under the sheet goes home when the bot is gone.
  if (bot === undefined) {
    return null;
  }

  return <TasksSheet server={current!} bot={bot} />;
}
