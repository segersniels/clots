import type { BotId } from "@clots/contracts";
import { useLocalSearchParams } from "expo-router";

import { useStore } from "@/hooks/use-store";
import { pullRequestRefOf, pullRequestStore } from "@/utils/pull-requests";
import { server } from "@/utils/server";

/**
 * Reads the pull request of a screen of the review sheet, from the bot and the key in its route.
 * The bot's server loads it, because its gh login opened the pull request.
 */
export function usePullRequest() {
  const { botId, key } = useLocalSearchParams<{ botId: BotId; key: string }>();
  const client = useStore(server)!.client;
  const pullRequestRef = pullRequestRefOf(key);
  const state = useStore(pullRequestStore(client, botId, pullRequestRef));
  const pullRequest = state.status === "loaded" ? state.pull : null;
  const error = state.status === "failed" ? state.message : null;

  return { client, botId, key, pullRequestRef, pullRequest, error };
}
