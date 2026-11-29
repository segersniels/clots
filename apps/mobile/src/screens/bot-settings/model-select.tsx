import type { ClotsClient } from "@clots/client-runtime";
import { BotModel, type BotSummary } from "@clots/contracts";
import { View } from "react-native";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PANE_ROW, PANE_ROW_LABEL } from "./pane";
import { Text } from "@/components/ui/text";

/** Writes the name of a model as the web client shows it, such as "Sonnet". */
const modelLabel = (model: BotModel) => model.charAt(0).toUpperCase() + model.slice(1);

/**
 * Lets the operator change the model of a bot, for example a faster one for simple tasks. A clone has
 * the model of the bot that it mirrors, so its row only shows it.
 */
export function ModelSelect({ client, bot }: { client: ClotsClient; bot: BotSummary }) {
  return (
    <View className={PANE_ROW}>
      <Text className={PANE_ROW_LABEL}>Model</Text>
      {bot.clonedFrom !== null && (
        <Text className="text-base text-muted-foreground">{modelLabel(bot.model)}</Text>
      )}
      {bot.clonedFrom === null && (
        <Select value={bot.model} onValueChange={(model) => void client.setBotModel(bot.id, model)}>
          <SelectTrigger accessibilityLabel="Model">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {" "}
            {BotModel.literals.map((model) => (
              <SelectItem key={model} value={model}>
                {modelLabel(model)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </View>
  );
}
