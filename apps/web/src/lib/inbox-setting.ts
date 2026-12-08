import { makeStore } from "@clots/client-runtime";

/** The storage key of the Inbox switch in Preferences. Each device has its own. */
const INBOX_KEY = "clots.inbox";

/** The storage key of the view that the sidebar shows while the Inbox switch is on. */
const SIDEBAR_VIEW_KEY = "clots.sidebarView";

/** The views of the sidebar: the bots by project, or by what needs the operator. */
export type SidebarView = "projects" | "inbox";

/** Reads a stored value. A blocked storage gives `null`. */
const readStored = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

/** Keeps a value for the next start. A blocked storage only loses the choice. */
const keep = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // The next start shows the default.
  }
};

/** Whether the operator turned on the Inbox view. It is off until the operator turns it on. */
export const inboxEnabled = makeStore(readStored(INBOX_KEY) === "true");

/** The view that the sidebar shows while the Inbox switch is on. */
export const sidebarView = makeStore<SidebarView>(
  readStored(SIDEBAR_VIEW_KEY) === "inbox" ? "inbox" : "projects",
);

/** Turns the Inbox view on or off for this device. */
export const setInboxEnabled = (enabled: boolean) => {
  inboxEnabled.set(() => enabled);
  keep(INBOX_KEY, String(enabled));
};

/** Shows the bots by project or in the inbox, and keeps the choice. */
export const setSidebarView = (view: SidebarView) => {
  sidebarView.set(() => view);
  keep(SIDEBAR_VIEW_KEY, view);
};
