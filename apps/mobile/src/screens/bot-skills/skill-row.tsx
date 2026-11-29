import type { BotSkill } from "@clots/contracts";
import { Pressable, View } from "react-native";

import { BoxIcon } from "./box-icon";
import { Text } from "@/components/ui/text";

/**
 * Shows one own skill as a filled row. A press opens the editor. In a clone, the row only shows
 * the skill, because the bot that the clone mirrors owns it.
 */
export function SkillRow({
  skill,
  replaces,
  readOnly,
  onEdit,
}: {
  skill: BotSkill;
  replaces: boolean;
  readOnly: boolean;
  onEdit: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={readOnly}
      onPress={onEdit}
      className="flex-row items-center gap-2.5 rounded-xl bg-muted px-3 py-2.5 active:bg-accent"
    >
      <BoxIcon size={17} />
      <View className="min-w-0 flex-1">
        <View className="flex-row items-center gap-1.5">
          <Text numberOfLines={1} className="shrink text-base text-foreground">
            {skill.name}
          </Text>
          {replaces && (
            <Text className="rounded-md bg-background px-1.5 py-px text-xs text-muted-foreground">
              replaces yours
            </Text>
          )}
        </View>
        <Text numberOfLines={1} className="text-sm text-muted-foreground">
          {skill.description}
        </Text>
      </View>
    </Pressable>
  );
}
