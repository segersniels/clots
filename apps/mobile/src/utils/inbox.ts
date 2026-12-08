import "expo-sqlite/localStorage/install";

import { makeStore } from "@clots/client-runtime";

/** The storage key of the view of the bot list, the same as in the web client. */
const VIEW_KEY = "clots.sidebarView";

/** Whether the bot list shows the inbox view in place of the projects. */
export const inboxOpen = makeStore(localStorage.getItem(VIEW_KEY) === "inbox");

/** Shows the inbox view or the projects, and keeps the choice for the next start. */
export const setInboxOpen = (open: boolean) => {
  localStorage.setItem(VIEW_KEY, open ? "inbox" : "projects");
  inboxOpen.set(() => open);
};
