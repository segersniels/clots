import type { BotSkill, BotSummary } from "@clots/contracts";
import { useRouter } from "expo-router";
import { View } from "react-native";

import { SheetAddAction, SheetField } from "@/components/ui/sheet";
import { Text } from "@/components/ui/text";
import { useStore } from "@/hooks/use-store";
import type { Server } from "@/utils/server";

import { SkillRow } from "./skill-row";

/**
 * Lists the skills that only this bot has, from the skill files in its notes, as a section of its
 * details. The bot can write them too, so the list follows the files while the sheet is open. The editor is a sheet of its own. A
 * clone shows the skills of the bot that it mirrors, and cannot change them.
 */
export function BotSkills({ server: { client }, bot }: { server: Server; bot: BotSummary }) {
  const own = useStore(client.botSkills(bot.id));
  const listed = useStore(client.skills(bot.id));
  const router = useRouter();
  const isClone = bot.clonedFrom !== null;
  const replacing = new Set(
    listed.filter((skill) => skill.replaces === true).map((skill) => skill.name),
  );

  const openEditor = (skill: BotSkill | undefined) =>
    router.push({
      pathname: "/bots/[botId]/skill",
      params: { botId: bot.id, ...(skill === undefined ? {} : { name: skill.name }) },
    });

  // A clone with no skills has nothing to show, and cannot add one.
  if (isClone && (own === null || own.length === 0)) {
    return null;
  }

  return (
    <SheetField
      label="Skills"
      action={
        !isClone && (
          <SheetAddAction accessibilityLabel="New skill" onPress={() => openEditor(undefined)} />
        )
      }
    >
      {own !== null && own.length === 0 && (
        <Text className="px-1 text-sm text-muted-foreground">
          No skills yet. Add one, or ask {bot.name} to write one.
        </Text>
      )}

      {own !== null && own.length > 0 && (
        <View className="gap-1">
          {own.map((skill) => (
            <SkillRow
              key={skill.name}
              skill={skill}
              replaces={replacing.has(skill.name)}
              readOnly={isClone}
              onEdit={() => openEditor(skill)}
            />
          ))}
        </View>
      )}
    </SheetField>
  );
}
