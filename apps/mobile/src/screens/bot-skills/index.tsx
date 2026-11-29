import type { BotSkill, BotSummary } from "@clots/contracts";
import { BottomSheet, RNHostView } from "@expo/ui";
import { useState } from "react";
import { ActivityIndicator, Alert, ScrollView, View } from "react-native";

import { Button } from "@/components/ui/button";
import { useCssVariable } from "@/hooks/use-css-variable";
import { useStore } from "@/hooks/use-store";
import type { Server } from "@/utils/server";

import { SkillForm } from "./skill-form";
import { SkillRow } from "./skill-row";
import { Text } from "@/components/ui/text";

/**
 * Lists the skills that only this bot has, from the skill files in its notes. The bot can write
 * them too, so the list follows the files while the screen is open. The editor opens in a sheet. A
 * clone shows the skills of the bot that it mirrors, and cannot change them.
 */
export function BotSkills({ server: { client }, bot }: { server: Server; bot: BotSummary }) {
  const own = useStore(client.botSkills(bot.id));
  const listed = useStore(client.skills(bot.id));
  const [editing, setEditing] = useState<{ skill: BotSkill | undefined; round: number } | null>(
    null,
  );
  const [sheetOpen, setSheetOpen] = useState(false);
  const sheetColor = useCssVariable("--background");
  const isClone = bot.clonedFrom !== null;

  const ownNames = new Set((own ?? []).map((skill) => skill.name));
  const replacing = new Set(
    listed.filter((skill) => skill.replaces === true).map((skill) => skill.name),
  );
  // An operator skill of an own skill's name is not listed, but the own skill marks it.
  const operatorNames = new Set([
    ...listed.filter((skill) => !ownNames.has(skill.name)).map((skill) => skill.name),
    ...replacing,
  ]);

  const openEditor = (skill: BotSkill | undefined) => {
    setEditing({ skill, round: (editing?.round ?? 0) + 1 });
    setSheetOpen(true);
  };

  const remove = (name: string) => {
    setSheetOpen(false);

    // The list follows the skill files, so a skill that the server did not delete stays in the list.
    client.deleteBotSkill(bot.id, name).catch(() => {});
  };

  const confirmDelete = (name: string) =>
    Alert.alert(
      `Delete ${name}?`,
      `${bot.name} stops using this skill, and its folder is deleted. You cannot undo this.`,
      [
        { text: "Cancel", style: "cancel" },
        { text: "Delete", style: "destructive", onPress: () => remove(name) },
      ],
    );

  return (
    <>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        className="bg-background"
        contentContainerClassName="gap-3 px-4 py-3"
      >
        {own === null && <ActivityIndicator />}

        {own !== null && own.length === 0 && !isClone && (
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

        {own !== null && !isClone && (
          <View className="self-start">
            <Button variant="outline" onPress={() => openEditor(undefined)}>
              New skill
            </Button>
          </View>
        )}
      </ScrollView>

      <BottomSheet
        isPresented={sheetOpen}
        onDismiss={() => setSheetOpen(false)}
        snapPoints={["full"]}
        containerColor={sheetColor}
        contentPadding={0}
      >
        {editing !== null && (
          <RNHostView>
            <SkillForm
              key={editing.round}
              client={client}
              bot={bot}
              skill={editing.skill}
              ownNames={ownNames}
              operatorNames={operatorNames}
              onDone={() => setSheetOpen(false)}
              onDelete={() => confirmDelete(editing.skill!.name)}
            />
          </RNHostView>
        )}
      </BottomSheet>
    </>
  );
}
