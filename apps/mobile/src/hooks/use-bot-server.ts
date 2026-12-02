import type { BotId } from "@clots/contracts";

import { useStore } from "@/hooks/use-store";
import { server } from "@/utils/server";

/** The list of an app that has no server yet. */
const NO_SERVERS = { get: () => [], subscribe: () => () => {} };

/**
 * Tells where a bot runs, for the "Runs on" text and the grey offline rows. `shown` is false while the
 * phone has one server, so none of that shows.
 */
export const useBotServer = (botId: BotId) => {
  const client = useStore(server)?.client;
  const list = useStore(client?.list ?? NO_SERVERS);
  // The state comes from the list, which changes, and not from `serverOfBot`, which the compiler would keep per bot.
  const key = client?.serverOfBot(botId)?.key;
  const found = list.find((each) => each.key === key);

  return {
    shown: list.length > 1,
    name: found?.name,
    // A short drop does not grey the bot: the list says offline only after 20 seconds without a connection.
    offline: found?.state === "offline",
  };
};
