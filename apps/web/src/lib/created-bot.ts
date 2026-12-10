import type { BotId } from "@clots/contracts";

/** The bot that the operator just created. Its page opens the details pane, so the operator writes its instructions next. */
let createdBot: BotId | null = null;

/** Records a newly created bot so its thread page can focus the instructions field once. */
export function markCreatedBot(botId: BotId) {
  createdBot = botId;
}

/** Checks whether the operator just created this bot, and forgets it, so the page reacts only once. */
export function takeCreatedBot(botId: BotId) {
  if (createdBot !== botId) {
    return false;
  }

  createdBot = null;

  return true;
}
