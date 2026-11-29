import type { ClotsClient } from "@clots/client-runtime";
import type { BotSummary } from "@clots/contracts";
import { Pressable, View } from "react-native";

import { useDeleteBot } from "@/hooks/use-delete-bot";

import { PANE_ROW, PANE_ROWS } from "./pane";
import { Text } from "@/components/ui/text";

/** Deletes the bot after the operator confirms it. It stands alone, so a slip of the finger does not reach it. */
export function DeleteBot({ client, bot }: { client: ClotsClient; bot: BotSummary }) {
  const confirmDelete = useDeleteBot(client, bot);

  return (
    <View className={PANE_ROWS}>
      <Pressable
        accessibilityRole="button"
        onPress={confirmDelete}
        className={`${PANE_ROW} active:bg-muted`}
      >
        <Text className="text-base text-destructive">Delete</Text>
      </Pressable>
    </View>
  );
}
