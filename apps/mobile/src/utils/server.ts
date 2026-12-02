import "expo-sqlite/localStorage/install";

import { makeServers, makeStore, type Servers } from "@clots/client-runtime";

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

/** Turns what the operator typed, such as `clots.example.ts.net/`, into the origin of the server. */
export const toServerOrigin = (input: string) => {
  const address = input.trim().replace(/\/+$/, "");

  return /^https?:\/\//.test(address) ? address : `https://${address}`;
};

/** Switches the app to the server at `origin` and keeps the address for the next start. */
export const connectToServer = (origin: string) => {
  const previous = server.get();
  if (previous?.origin === origin) {
    return;
  }

  localStorage.setItem(STORAGE_KEY, origin);
  server.set(() => open(origin));
  void previous?.client.dispose();
};
