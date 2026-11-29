import type { Store } from "@clots/client-runtime";
import { useSyncExternalStore } from "react";

/** Reads a client-runtime store and renders again when it changes. */
export const useStore = <T>(store: Store<T>): T => useSyncExternalStore(store.subscribe, store.get);
