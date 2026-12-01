import type { ClotsClient } from "@clots/client-runtime";
import type { BotSummary } from "@clots/contracts";
import { useLocalSearchParams } from "expo-router";

import { useStore } from "@/hooks/use-store";
import { RoutineForm } from "@/screens/routines/routine-form";
import { server } from "@/utils/server";

/** Opens the form on the routine with `id`, or on a new routine. The form starts with the text of the routine, so it waits for the routines of the bot. */
function RoutineSheet({
  client,
  bot,
  id,
}: {
  client: ClotsClient;
  bot: BotSummary;
  id: string | undefined;
}) {
  const schedules = useStore(client.schedules(bot.id));
  const schedule = schedules?.find((other) => other.id === id);
  if (id !== undefined && schedule === undefined) {
    return null;
  }

  return <RoutineForm client={client} bot={bot} schedule={schedule} />;
}

export default function RoutineRoute() {
  const { botId, id } = useLocalSearchParams<{ botId: string; id?: string }>();
  const current = useStore(server);
  const bots = useStore(current!.client.bots);
  const bot = bots.find((other) => other.id === botId);

  // The bot list is still on its way after a cold start on this route, or the bot was deleted.
  if (bot === undefined) {
    return null;
  }

  return <RoutineSheet client={current!.client} bot={bot} id={id} />;
}
