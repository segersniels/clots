import { moodOf } from "@clots/client-runtime";
import type { ClotsClient } from "@clots/client-runtime";
import type { BotSummary } from "@clots/contracts";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { Character } from "@/components/character";

import { CharacterPicker } from "@/components/character-picker";
import { Text, TextInput } from "@/components/ui/text";
import { useBotServer } from "@/hooks/use-bot-server";

/**
 * Shows the character and the name of a bot. A press on the character opens its picker, and the
 * name is a field. A clone has the look of the bot that it mirrors, so only its name is editable.
 */
export function BotIdentity({ client, bot }: { client: ClotsClient; bot: BotSummary }) {
  const [name, setName] = useState(bot.name);
  const botServer = useBotServer(bot.id);
  const [pickerOpen, setPickerOpen] = useState(false);

  const saveName = () => {
    const trimmed = name.trim();

    // A bot always has a name, so an empty field goes back to the saved one.
    if (trimmed === "") {
      setName(bot.name);

      return;
    }

    if (trimmed !== bot.name) {
      void client.updateBot(bot.id, { name: trimmed });
    }
  };

  const character = <Character shape={bot.shape} color={bot.color} mood={moodOf(bot)} size={72} />;

  return (
    // The sheet has no header, so the top room keeps the character clear of the grabber.
    <View className="items-center gap-1.5 pt-6">
      {bot.clonedFrom !== null && <View className="p-2">{character}</View>}
      {bot.clonedFrom === null && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Edit character"
          accessibilityState={{ expanded: pickerOpen }}
          onPress={() => setPickerOpen(!pickerOpen)}
          className={`rounded-2xl p-2 active:bg-muted ${pickerOpen ? "bg-muted" : ""}`}
        >
          {character}
        </Pressable>
      )}

      <TextInput
        value={name}
        onChangeText={setName}
        onBlur={saveName}
        accessibilityLabel="Name"
        returnKeyType="done"
        className="min-w-32 rounded-lg text-center text-[16px] font-medium text-foreground"
        // Android ignores the padding classes on a text field, so the padding is a style.
        style={{ paddingHorizontal: 12, paddingVertical: 6 }}
      />
      {botServer.shown && (
        <Text className="text-[13px] text-muted-foreground">
          Runs on {botServer.name}
          {botServer.offline ? " · offline" : ""}
        </Text>
      )}

      {pickerOpen && bot.clonedFrom === null && (
        <View className="w-full pt-3">
          <CharacterPicker
            color={bot.color}
            shape={bot.shape}
            onColorChange={(color) => void client.updateBot(bot.id, { color })}
            onShapeChange={(shape) => void client.updateBot(bot.id, { shape })}
          />
        </View>
      )}
    </View>
  );
}
