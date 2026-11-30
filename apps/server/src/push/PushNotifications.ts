import type { BotId, BotSummary } from "@clots/contracts";

/** The address of the Expo push service, which passes a notification on to Apple or Google. */
const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";

/** The answer of the Expo push service for one notification. */
interface PushTicket {
  readonly status: "ok" | "error";
  readonly details?: { readonly error?: string };
}

/** Lists the ids of the bots that work now. */
export const workingBotIds = (bots: ReadonlyArray<BotSummary>) =>
  new Set(bots.filter((bot) => bot.status === "working").map((bot) => bot.id));

/** Finds the bots that worked before and are idle now, as the desktop app does for its notifications. */
export const finishedBots = (workedBefore: ReadonlySet<BotId>, bots: ReadonlyArray<BotSummary>) =>
  bots.filter((bot) => workedBefore.has(bot.id) && bot.status === "idle");

/**
 * Tells each phone that a bot finished, with the bot name and its status line. It returns the phones
 * that cannot get notifications anymore, so the server forgets them.
 */
export async function sendBotNotification(
  tokens: ReadonlyArray<string>,
  bot: BotSummary,
  unreadCount: number,
): Promise<ReadonlyArray<string>> {
  const response = await fetch(EXPO_PUSH_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(
      tokens.map((to) => ({
        to,
        title: bot.name,
        body: bot.statusLine,
        sound: "default",
        // The app icon counts the unread bots.
        badge: unreadCount,
        // The app opens this bot after a tap.
        data: { botId: bot.id },
        // A new notification of the same bot replaces its last one.
        collapseId: bot.id,
        tag: bot.id,
      })),
    ),
  });

  if (!response.ok) {
    throw new Error(`The Expo push service answered ${response.status}`);
  }

  const { data: tickets } = (await response.json()) as { data: ReadonlyArray<PushTicket> };

  return tokens.filter((_, index) => tickets[index]?.details?.error === "DeviceNotRegistered");
}
