import {
  botsToNotify,
  countsInBadge,
  type BotId,
  type BotSummary,
  type DesktopAppBridge,
} from "@clots/contracts";

import { client } from "./client.ts";
import { notificationsWanted } from "./lib/notification-setting.ts";

declare global {
  interface Window {
    /** The calls of the Clots app. A browser has none, so it shows no notifications. */
    readonly clotsApp?: DesktopAppBridge;
  }
}

/**
 * Shows a system notification when a bot finishes a turn or waits for the operator, as a chat app
 * does for a new message. The conversation that the operator looks at stays quiet, and the operator
 * can turn the notifications of this device off. A click opens the bot. It also keeps the number of unread bots on the app icon. Only the Clots app does this: a
 * browser tab stays quiet.
 */
export const startBotNotifications = (
  isOpen: (botId: BotId) => boolean,
  openBot: (botId: BotId) => void,
) => {
  const app = window.clotsApp;

  if (app === undefined) {
    return;
  }

  let before: ReadonlyArray<BotSummary> = [];
  let unreadCount: number | undefined;

  client.bots.subscribe(() => {
    const bots = client.bots.get();

    // The app icon counts the unread and waiting bots, as a chat app counts its unread chats.
    const unread = bots.filter(countsInBadge).length;
    if (unread !== unreadCount) {
      void app.setBadgeCount?.(unread);
    }

    unreadCount = unread;

    const changed = botsToNotify(before, bots);
    before = bots;

    // The list above stays current, so a switch back on does not notify about the time before it.
    if (!notificationsWanted()) {
      return;
    }

    for (const bot of changed) {
      // The operator looks at this conversation, so they see the change there.
      if (document.hasFocus() && isOpen(bot.id)) {
        continue;
      }

      // The tag makes a new notification of the same bot replace its last one.
      const notification = new Notification(bot.name, { body: bot.statusLine, tag: bot.id });
      notification.addEventListener("click", () => {
        void app.revealWindow();
        openBot(bot.id);
      });
    }
  });
};
