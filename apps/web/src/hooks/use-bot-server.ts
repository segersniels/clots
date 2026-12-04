import type { BotId } from "@clots/contracts";

import { servers, useStore } from "@/client.ts";

/**
 * Tells where a bot runs, for the "Runs on" text and the grey offline rows. `shown` is false while the
 * app has one server, so none of that shows.
 */
export const useBotServer = (botId: BotId) => {
  const list = useStore(servers.list);
  // The state comes from the list, which changes, and not from `serverOfBot`, which the compiler would keep per bot.
  const key = servers.serverOfBot(botId)?.key;
  const server = list.find((each) => each.key === key);

  return {
    shown: list.length > 1,
    name: server?.name,
    /** The bot runs on the page's own server. */
    primary: server?.primary ?? true,
    // A short drop does not grey the bot, but a server that has not connected since the start does.
    offline: server !== undefined && !server.live,
  };
};

/** Gives the "Runs on" line of a bot, such as "Runs on mbp · offline". */
export const runsOnText = (server: { name: string | undefined; offline: boolean }) => {
  const place = server.name === "This device" ? "this device" : server.name;

  return server.offline ? `Runs on ${place} · offline` : `Runs on ${place}`;
};
