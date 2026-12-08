import { makeStore } from "@clots/client-runtime";

/** The storage key of the view that the sidebar shows. Each device has its own. */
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

/** The view that the sidebar shows. The projects show until the operator opens the inbox. */
export const sidebarView = makeStore<SidebarView>(
  readStored(SIDEBAR_VIEW_KEY) === "inbox" ? "inbox" : "projects",
);

/** Shows the bots by project or in the inbox, and keeps the choice. */
export const setSidebarView = (view: SidebarView) => {
  sidebarView.set(() => view);
  keep(SIDEBAR_VIEW_KEY, view);
};
