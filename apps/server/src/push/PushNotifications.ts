import type { BotSummary } from "@clots/contracts";

/**
 * The address of the Clots push relay (`apps/relay`). It passes a notification on to the Expo push
 * service, which passes it on to Apple or Google. Expo accepts a push to the Clots app only with a
 * token of its account, and the relay holds that token. The relay takes the format of Expo.
 */
const PUSH_RELAY_URL = "https://push.clots.app";

/** The answer of the Expo push service for one notification. */
interface PushTicket {
  readonly status: "ok" | "error";
  readonly details?: { readonly error?: string };
}

/**
 * Tells each phone that a bot finished or waits, with the bot name and its status line. It returns the phones
 * that cannot get notifications anymore, so the server forgets them.
 */
export async function sendBotNotification(
  tokens: ReadonlyArray<string>,
  bot: BotSummary,
  unreadCount: number,
): Promise<ReadonlyArray<string>> {
  const response = await fetch(PUSH_RELAY_URL, {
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
    throw new Error(`The push relay answered ${response.status}`);
  }

  const { data: tickets } = (await response.json()) as { data: ReadonlyArray<PushTicket> };

  return tokens.filter((_, index) => tickets[index]?.details?.error === "DeviceNotRegistered");
}
