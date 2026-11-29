import "expo-sqlite/localStorage/install";

import { makeClotsClient, makeStore, type ClotsClient } from "@clots/client-runtime";

const STORAGE_KEY = "clots.server-address";

/** A clots server and the one connection of the app to it. */
export interface Server {
  readonly origin: string;
  readonly client: ClotsClient;
}

const open = (origin: string): Server => ({ origin, client: makeClotsClient(origin) });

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
