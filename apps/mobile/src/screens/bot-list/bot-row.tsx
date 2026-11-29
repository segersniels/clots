import { formatRecent, moodOf, needsOperator } from "@clots/client-runtime";
import type { BotSummary } from "@clots/contracts";
import { Link } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";

import { Character } from "@/components/character";
import { Chevron } from "@/components/chevron";
import { useStore } from "@/hooks/use-store";
import { server } from "@/utils/server";

import { BotMenu } from "./bot-menu";
import { SwipeDismissLayer, SwipeRow, useSwipeCount } from "./swipe-row";
import { Text } from "@/components/ui/text";

/** Keeps the bot rows apart from each other and from the heading above them. */
export const BOT_ROWS = "gap-1 pt-1";

/** Shows one bot: its character, its name, when it last spoke and what it does now. */
export function BotRow({ bot }: { bot: BotSummary }) {
  const client = useStore(server)?.client;
  const swipeCount = useSwipeCount();
  // A swipe does not end the press of the row, so the highlight holds only until a swipe starts.
  const [pressedInSwipe, setPressedInSwipe] = useState<number>();
  const highlighted = pressedInSwipe === swipeCount;
  const dotShown = needsOperator(bot);
  // A bot that waits or is unread needs the operator more than a working bot, so the dot wins.
  const spinnerShown = bot.status === "working" && !dotShown;
  const unreadReply = bot.unread && moodOf(bot) === "waiting";

  return (
    <SwipeRow bot={bot}>
      <BotMenu bot={bot}>
        <Link href={{ pathname: "/bots/[botId]", params: { botId: bot.id } }} asChild>
          <Pressable
            // A screen reader cannot swipe, so the swipe actions are also actions of the row.
            accessibilityActions={[
              { name: "unread", label: bot.unread ? "Mark as read" : "Mark as unread" },
              { name: "pin", label: bot.pinned ? "Unpin" : "Pin" },
            ]}
            onAccessibilityAction={(event) => {
              if (event.nativeEvent.actionName === "unread") {
                void client?.setBotUnread(bot.id, !bot.unread);
              }

              if (event.nativeEvent.actionName === "pin") {
                void client?.setBotPinned(bot.id, !bot.pinned);
              }
            }}
            onPressIn={() => setPressedInSwipe(swipeCount)}
            onPressOut={() => setPressedInSwipe(undefined)}
            className={`flex-row items-center gap-2.5 rounded-xl px-2.5 py-2 ${highlighted ? "bg-accent" : ""}`}
          >
            <Character shape={bot.shape} color={bot.color} mood={moodOf(bot)} />
            <View className="min-w-0 flex-1">
              <View className="flex-row items-baseline gap-2">
                <Text
                  numberOfLines={1}
                  className={`flex-1 text-base text-foreground ${bot.unread ? "font-semibold" : "font-medium"}`}
                >
                  {bot.name}
                </Text>
                {bot.lastMessageAt !== null && (
                  <Text className="text-xs text-muted-foreground">
                    {formatRecent(bot.lastMessageAt)}
                  </Text>
                )}
              </View>
              <View className="flex-row items-center gap-2">
                <Text
                  numberOfLines={1}
                  className={`flex-1 text-sm ${unreadReply ? "text-foreground" : "text-muted-foreground"}`}
                >
                  {bot.statusLine}
                </Text>
                {dotShown && <View className="size-2 rounded-full bg-attention" />}
                {spinnerShown && <ActivityIndicator size="small" />}
              </View>
            </View>
          </Pressable>
        </Link>
      </BotMenu>
    </SwipeRow>
  );
}

/** Shows the clones of an orchestrating bot as one closed line, which opens into their rows. */
export function CloneGroup({ clones }: { clones: ReadonlyArray<BotSummary> }) {
  const [expanded, setExpanded] = useState(false);
  const working = clones.filter((clone) => clone.status !== "idle").length;
  // A closed group hides the dots of its clones, so the line shows one for them.
  const dotShown = !expanded && clones.some(needsOperator);

  return (
    <View className="pt-1 pb-2">
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        onPress={() => setExpanded(!expanded)}
        hitSlop={12}
        className="flex-row items-center gap-1.5 pr-2.5 pl-14"
      >
        <Chevron open={expanded} />
        <Text className="text-sm text-muted-foreground">
          {clones.length === 1 ? "1 clone" : `${clones.length} clones`}
          {working > 0 && ` · ${working} working`}
        </Text>
        {dotShown && <View className="ml-auto size-2 rounded-full bg-attention" />}
        <SwipeDismissLayer />
      </Pressable>
      {expanded && (
        <View className={`${BOT_ROWS} pl-4`}>
          {clones.map((clone) => (
            <BotRow key={clone.id} bot={clone} />
          ))}
        </View>
      )}
    </View>
  );
}
