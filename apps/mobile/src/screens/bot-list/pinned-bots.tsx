import { moodOf, needsOperator } from "@clots/client-runtime";
import type { BotSummary } from "@clots/contracts";
import { Link } from "expo-router";
import { MonitorOff } from "lucide-react-native";
import { Pressable, useWindowDimensions, View } from "react-native";

import { Character } from "@/components/character";
import { useBotServer } from "@/hooks/use-bot-server";
import { useCssVariable } from "@/hooks/use-css-variable";

import { BotMenu } from "./bot-menu";
import { SwipeDismissLayer } from "./swipe-row";
import { Text } from "@/components/ui/text";

/** The space at each side of the tiles: the inset of the bot list and the inset of the strip. A name then starts where the group headings start. */
const STRIP_INSET = 8 + 6;

/** A pinned bot's tile: its character over its name, with the dot of a bot that needs the operator. */
function PinnedTile({ bot, width }: { bot: BotSummary; width: number }) {
  const botServer = useBotServer(bot.id);
  const mutedForeground = useCssVariable("--muted-foreground");

  return (
    <BotMenu bot={bot} style={{ width }}>
      <Link href={{ pathname: "/bots/[botId]", params: { botId: bot.id } }} asChild>
        <Pressable
          // The menu around the tile takes the height of its content, so the tile states its height.
          style={{ width, height: width }}
          className={`items-center justify-center gap-1 rounded-xl px-1 active:bg-accent ${botServer.offline ? "opacity-50" : ""}`}
        >
          <Character shape={bot.shape} color={bot.color} mood={moodOf(bot)} size={56} />
          <Text numberOfLines={1} className="w-full text-center text-sm text-foreground">
            {bot.name}
          </Text>
          {/* An offline bot cannot answer, so the offline icon takes the place of the dot. */}
          {botServer.offline && (
            <View className="absolute top-2.5 right-2.5">
              <MonitorOff size={14} color={mutedForeground} />
            </View>
          )}
          {needsOperator(bot) && !botServer.offline && (
            <View className="absolute top-2.5 right-2.5 size-2 rounded-full bg-attention" />
          )}
        </Pressable>
      </Link>
    </BotMenu>
  );
}

/** Shows the pinned bots three to a row. More bots take new rows, so no pinned bot hides. */
export function PinnedBots({ bots }: { bots: ReadonlyArray<BotSummary> }) {
  const { width } = useWindowDimensions();
  // A whole number keeps the third tile in the row: a fraction can round up past the width.
  const tileWidth = Math.floor((width - STRIP_INSET * 2) / 3);

  return (
    <View className="flex-row flex-wrap px-1.5">
      {bots.map((bot) => (
        <PinnedTile key={bot.id} bot={bot} width={tileWidth} />
      ))}
      <SwipeDismissLayer />
    </View>
  );
}
