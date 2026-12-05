import type { BotId } from "@clots/contracts";

import { client } from "../client.ts";

/**
 * Waits until the bot list has the new bot. The server answers before the list does, and the page
 * of a bot that is not in the list takes it for a deleted bot and goes home.
 */
export const untilListed = (botId: BotId) =>
  new Promise<void>((resolve) => {
    const check = () => {
      if (!client.bots.get().some((bot) => bot.id === botId)) {
        return;
      }

      stop();
      resolve();
    };
    const stop = client.bots.subscribe(check);

    check();
  });
