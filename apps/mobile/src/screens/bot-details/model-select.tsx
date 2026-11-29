import type { ClotsClient } from "@clots/client-runtime";
import { BotModel, type BotSummary } from "@clots/contracts";

import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
import { Text } from "@/components/ui/text";

/** Writes the name of a model as the web client shows it, such as "Sonnet". */
const modelLabel = (model: BotModel) => model.charAt(0).toUpperCase() + model.slice(1);

/**
 * Lets the operator change the model of a bot, for example a faster one for simple tasks. A clone has
 * the model of the bot that it mirrors, so it only shows it.
 */
export function ModelSelect({ client, bot }: { client: ClotsClient; bot: BotSummary }) {
  if (bot.clonedFrom !== null) {
    return <Text className="px-2 text-base text-muted-foreground">{modelLabel(bot.model)}</Text>;
  }

  return (
    <Select value={bot.model} onValueChange={(model) => void client.setBotModel(bot.id, model)}>
      <SelectTrigger accessibilityLabel="Model" className="h-11" />
      <SelectContent>
        {BotModel.literals.map((model) => (
          <SelectItem key={model} value={model}>
            {modelLabel(model)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
