import { makeServers, type Store } from "@clots/client-runtime";
import { useSyncExternalStore } from "react";

/** Checks whether this page is the desktop app's own server, which the app calls "This device". */
export const isDesktopLocal = () =>
  "clotsApp" in window && ["127.0.0.1", "localhost"].includes(window.location.hostname);

/**
 * The servers of this page: the server that serves it, and the servers that the operator added on
 * this device. Each bot call goes to the bot's own server.
 */
export const servers = makeServers({
  primaryOrigin: window.location.origin,
  ...(isDesktopLocal() ? { primaryName: "This device" } : {}),
  storage: localStorage,
});

/** The client of this page. Bot calls go to the bot's own server, and server-wide calls to the page's server. */
export const client = servers;

/** Ignores the changes of a store, so the store lets go of its server stream while nobody listens. */
const ignoreChanges = () => () => {};

/** Reads a client-runtime store and renders again when it changes. An inactive view shows the last value and does not listen. */
export const useStore = <T>(store: Store<T>, active = true): T =>
  useSyncExternalStore(active ? store.subscribe : ignoreChanges, store.get);
