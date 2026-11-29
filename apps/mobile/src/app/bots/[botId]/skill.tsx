import type { ClotsClient } from "@clots/client-runtime";
import type { BotSummary } from "@clots/contracts";
import { useLocalSearchParams } from "expo-router";

import { useStore } from "@/hooks/use-store";
import { SkillForm } from "@/screens/bot-skills/skill-form";
import { server } from "@/utils/server";

/** Opens the form on the skill with `name`, or on a new skill. The form starts with the text of the skill, so it waits for the skills of the bot. */
function SkillSheet({
  client,
  bot,
  name,
}: {
  client: ClotsClient;
  bot: BotSummary;
  name: string | undefined;
}) {
  const own = useStore(client.botSkills(bot.id));
  if (own === null) {
    return null;
  }

  return <SkillForm client={client} bot={bot} skill={own.find((skill) => skill.name === name)} />;
}

export default function SkillRoute() {
  const { botId, name } = useLocalSearchParams<{ botId: string; name?: string }>();
  const current = useStore(server);
  const bots = useStore(current!.client.bots);
  const bot = bots.find((other) => other.id === botId);

  // The bot list is still on its way after a cold start on this route, or the bot was deleted.
  if (bot === undefined) {
    return null;
  }

  return <SkillSheet client={current!.client} bot={bot} name={name} />;
}
