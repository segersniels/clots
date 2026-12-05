import "expo-sqlite/localStorage/install";

import { makeServers, makeStore, type Servers } from "@clots/client-runtime";
import { AppState } from "react-native";

const STORAGE_KEY = "clots.server-address";

/**
 * The phone's servers: the one it connected to first, and the ones the operator added. `client` sends
 * each bot call to the bot's own server, and `origin` is the first server's address.
 */
export interface Server {
  readonly origin: string;
  readonly client: Servers;
}

const open = (origin: string): Server => ({
  origin,
  client: makeServers({ primaryOrigin: origin, storage: localStorage }),
});

const savedOrigin = localStorage.getItem(STORAGE_KEY);

/** Holds the server that this phone uses. It is `null` until the operator enters an address. */
export const server = makeStore<Server | null>(savedOrigin === null ? null : open(savedOrigin));

/**
 * A stream can stop without an error while the phone holds the app in the background. An added
 * server that was away waits minutes between tries. The operator who comes back to the app gets
 * new streams and a try at once.
 */
AppState.addEventListener("change", (state) => {
  if (state !== "active") {
    return;
  }

  const client = server.get()?.client;
  client?.resubscribe();
  client?.wake();
});

/** Turns what the operator typed, such as `clots.example.ts.net/`, into the origin of the server. */
export const toServerOrigin = (input: string) => {
  const address = input.trim().replace(/\/+$/, "");

  return /^https?:\/\//.test(address) ? address : `https://${address}`;
};

/**
 * Switches the app to the server at `origin`, or to no server, and keeps the choice for the next
 * start. It gives the last server and leaves its connections open, so the caller can still tell it
 * something before it closes them.
 */
export const switchServer = (origin: string | null) => {
  const previous = server.get();
  if (origin === null) {
    localStorage.removeItem(STORAGE_KEY);
  } else {
    localStorage.setItem(STORAGE_KEY, origin);
  }

  server.set(() => (origin === null ? null : open(origin)));

  return previous;
};

/** Switches the app to the server at `origin` and keeps the address for the next start. */
export const connectToServer = (origin: string) => {
  if (server.get()?.origin === origin) {
    return;
  }

  void switchServer(origin)?.client.dispose();
};
