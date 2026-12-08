import "expo-sqlite/localStorage/install";

import { makeStore } from "@clots/client-runtime";

/** The storage key of the Inbox switch, the same as in the web client. */
const INBOX_KEY = "clots.inbox";

/** The storage key of the view of the bot list, the same as in the web client. */
const VIEW_KEY = "clots.sidebarView";

/** Whether the operator turned on the Inbox view on this phone. It is off until the operator turns it on. */
export const inboxEnabled = makeStore(localStorage.getItem(INBOX_KEY) === "on");

/** Whether the bot list shows the inbox view in place of the projects. */
export const inboxOpen = makeStore(localStorage.getItem(VIEW_KEY) === "inbox");

/** Turns the Inbox view on or off. Off also brings the list back to the projects. */
export const setInboxEnabled = (enabled: boolean) => {
  localStorage.setItem(INBOX_KEY, enabled ? "on" : "off");
  inboxEnabled.set(() => enabled);

  if (!enabled) {
    setInboxOpen(false);
  }
};

/** Shows the inbox view or the projects, and keeps the choice for the next start. */
export const setInboxOpen = (open: boolean) => {
  localStorage.setItem(VIEW_KEY, open ? "inbox" : "projects");
  inboxOpen.set(() => open);
};
