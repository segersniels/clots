import type { ClotsClient } from "@clots/client-runtime";
import type { BotSummary } from "@clots/contracts";
import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import { Alert } from "react-native";

import { useStore } from "@/hooks/use-store";

/** Builds the action that deletes a bot after the operator confirms it, with the words of the web client. */
export function useDeleteBot(client: ClotsClient, bot: BotSummary) {
  const router = useRouter();
  const bots = useStore(client.bots);
  // A clone mirrors its bot, so the server deletes the clones with it.
  const cloneCount = bots.filter((other) => other.clonedFrom === bot.id).length;

  const remove = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);

    // The pages of a deleted bot have nothing to show, so the operator leaves them first.
    router.dismissTo("/");

    void client.deleteBot(bot.id);
  };

  return () => {
    const clones = cloneCount === 1 ? "clone" : `${cloneCount} clones`;
    const title =
      cloneCount === 0 ? `Delete ${bot.name}?` : `Delete ${bot.name} and its ${clones}?`;

    Alert.alert(
      title,
      "This deletes the thread, the routines and the notes of the bot. You cannot undo this.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Delete", style: "destructive", onPress: remove },
      ],
    );
  };
}
