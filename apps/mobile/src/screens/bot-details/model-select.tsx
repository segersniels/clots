import type { ClotsClient } from "@clots/client-runtime";
import { BotModel, type BotSummary } from "@clots/contracts";
import { View } from "react-native";

import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
import { Text } from "@/components/ui/text";

/** Writes the name of a model as the web client shows it, such as "Sonnet". */
const modelLabel = (model: BotModel) => model.charAt(0).toUpperCase() + model.slice(1);

/**
 * Lets the operator change the model of a bot, for example a faster one for simple tasks. The model
 * is a row of the details with its label, as "Works in" is for a new bot. A clone has the model of
 * the bot that it mirrors, so it only shows it.
 */
export function ModelSelect({ client, bot }: { client: ClotsClient; bot: BotSummary }) {
  return (
    <View className="flex-row items-center justify-between gap-3">
      <Text className="px-1 text-base text-muted-foreground">Model</Text>
      {bot.clonedFrom === null ? (
        <Select value={bot.model} onValueChange={(model) => void client.setBotModel(bot.id, model)}>
          <SelectTrigger accessibilityLabel="Model" />
          <SelectContent>
            {BotModel.literals.map((model) => (
              <SelectItem key={model} value={model}>
                {modelLabel(model)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : (
        <Text className="px-2 text-base text-muted-foreground">{modelLabel(bot.model)}</Text>
      )}
    </View>
  );
}
