import { BotModel, type BotSummary } from "@clots/contracts";

import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import { client } from "../client.ts";

/**
 * Lets the operator change the model of a bot, for example a faster one for simple tasks. Every model
 * is a Claude model, so the pill in the pane header names only the model. A clone has the model of the
 * bot that it mirrors, so its pill only shows it.
 */
export function ModelSelect({ bot }: { bot: BotSummary }) {
  if (bot.clonedFrom !== null) {
    return (
      <span className="inline-flex h-[30px] items-center px-2.5 text-sm font-medium capitalize">
        {bot.model}
      </span>
    );
  }

  return (
    <Select
      value={bot.model}
      onValueChange={(model) => client.setBotModel(bot.id, model as BotModel)}
    >
      <SelectTrigger
        variant="ghost"
        aria-label="Model"
        className="justify-center gap-[5px] rounded-[10px] px-2.5 font-medium data-[size=default]:h-[30px] [&_svg]:size-3.5"
      >
        <SelectValue className="capitalize" />
      </SelectTrigger>
      <SelectContent align="start">
        <SelectGroup>
          {BotModel.literals.map((model) => (
            <SelectItem key={model} value={model} className="capitalize">
              {model}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}
