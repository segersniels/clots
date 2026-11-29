import "expo-sqlite/localStorage/install";

import { makeStore, readSavedDrafts, saveDraftTo, type Draft } from "@clots/client-runtime";
import type { BotId } from "@clots/contracts";

/** Gives the storage of the app, which survives a restart. */
const storage = () => localStorage;

/** The unsent drafts of all bots. The bot list shows them, and the composer starts from them. */
export const drafts = makeStore(readSavedDrafts(storage));

/** Keeps the draft of a bot, or forgets it when it is empty. */
export const saveDraft = (botId: BotId, draft: Draft) => saveDraftTo(drafts, storage, botId, draft);
