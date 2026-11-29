import type { ClotsClient } from "@clots/client-runtime";
import type { BotSummary } from "@clots/contracts";
import { useState } from "react";
import type { TextInputProps } from "react-native";

import { useReferencePicker } from "@/hooks/use-reference-picker";
import { useStore } from "@/hooks/use-store";

/**
 * Holds the instructions of a bot while the operator edits them, and saves them when the field
 * loses the focus. The bot reads them when its next session starts. It returns the props of the
 * field, and the picker of the references in the text.
 */
export function useBotInstructions(client: ClotsClient, bot: BotSummary) {
  const [instructions, setInstructions] = useState(bot.instructions);
  const [saved, setSaved] = useState(bot.instructions);
  const skills = useStore(client.skills(bot.id));
  const bots = useStore(client.bots);
  const picker = useReferencePicker({
    skills,
    bots,
    botId: bot.id,
    projectId: bot.projectId,
    text: instructions,
    onChangeText: setInstructions,
  });

  // The instructions can change in another place, such as the web client.
  if (bot.instructions !== saved) {
    setSaved(bot.instructions);

    if (bot.instructions !== instructions.trim()) {
      setInstructions(bot.instructions);
    }
  }

  const fieldProps: TextInputProps = {
    ...picker.fieldProps,
    value: instructions,
    onChangeText: setInstructions,
    onBlur: (event) => {
      picker.fieldProps.onBlur?.(event);

      if (instructions.trim() !== bot.instructions) {
        void client.updateBot(bot.id, { instructions: instructions.trim() });
      }
    },
  };

  return { fieldProps, picker };
}
