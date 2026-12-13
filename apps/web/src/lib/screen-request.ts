import { makeStore } from "@clots/client-runtime";
import type { BotId } from "@clots/contracts";

/**
 * Holds the bot whose screen the operator opened from its take-over card. The details pane shows
 * that bot's screen, so the pane takes the request and opens the take-over window.
 */
export const screenRequest = makeStore<BotId | null>(null);
