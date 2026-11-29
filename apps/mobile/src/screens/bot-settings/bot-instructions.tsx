import type { ClotsClient } from "@clots/client-runtime";
import type { BotSummary } from "@clots/contracts";
import { useState } from "react";

import { useCssVariable } from "@/hooks/use-css-variable";
import { Text, TextInput } from "@/components/ui/text";

/**
 * Lets the operator edit the instructions of a bot. The bot reads them when its next session starts.
 * A clone shows the instructions of the bot that it mirrors as text.
 */
export function BotInstructions({ client, bot }: { client: ClotsClient; bot: BotSummary }) {
  const [instructions, setInstructions] = useState(bot.instructions);
  const [saved, setSaved] = useState(bot.instructions);
  const placeholder = useCssVariable("--muted-foreground");

  // The instructions can change in another place, such as the web client.
  if (bot.instructions !== saved) {
    setSaved(bot.instructions);

    if (bot.instructions !== instructions.trim()) {
      setInstructions(bot.instructions);
    }
  }

  const saveInstructions = () => {
    if (instructions.trim() !== bot.instructions) {
      void client.updateBot(bot.id, { instructions: instructions.trim() });
    }
  };

  if (bot.clonedFrom !== null) {
    return (
      <Text selectable className="text-base text-foreground">
        {bot.instructions}
      </Text>
    );
  }

  return (
    <TextInput
      value={instructions}
      onChangeText={setInstructions}
      onBlur={saveInstructions}
      accessibilityLabel="Instructions"
      placeholder="What this bot does and how it behaves"
      placeholderTextColor={placeholder}
      multiline
      autoFocus
      scrollEnabled={false}
      textAlignVertical="top"
      className="min-h-40 text-base text-foreground"
    />
  );
}
