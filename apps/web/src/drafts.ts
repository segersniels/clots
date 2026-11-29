import {
  DRAFT_KEY_PREFIX,
  makeStore,
  readSavedDrafts,
  saveDraftTo,
  type Draft,
} from "@clots/client-runtime";
import type { BotId } from "@clots/contracts";
import { useSyncExternalStore } from "react";

/** Gives the storage of the window. It throws when the browser blocks the storage. */
const storage = () => localStorage;

/** The unsent drafts of all bots. The sidebar shows them, and the composer starts from them. */
export const drafts = makeStore(readSavedDrafts(storage), (set) => {
  /** A composer in another window saves its draft there. The storage event brings it here. */
  const takeOtherWindow = (event: StorageEvent) => {
    if (event.key === null || event.key.startsWith(DRAFT_KEY_PREFIX)) {
      set(() => readSavedDrafts(storage));
    }
  };

  set(() => readSavedDrafts(storage));
  addEventListener("storage", takeOtherWindow);

  return () => removeEventListener("storage", takeOtherWindow);
});

/** Keeps the draft of a bot, or forgets it when it is empty. */
export const saveDraft = (botId: BotId, draft: Draft) => saveDraftTo(drafts, storage, botId, draft);

/** Reads the draft of one bot. Only a change to that draft renders the caller again. */
export const useDraft = (botId: BotId) =>
  useSyncExternalStore(drafts.subscribe, () => drafts.get().get(botId));
