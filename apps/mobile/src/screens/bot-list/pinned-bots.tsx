import { moodOf, needsOperator } from "@clots/client-runtime";
import type { BotSummary } from "@clots/contracts";
import { Link } from "expo-router";
import { BellOff, MonitorOff } from "lucide-react-native";
import { Pressable, useWindowDimensions, View } from "react-native";

import { Character } from "@/components/character";
import { Spinner } from "@/components/ui/spinner";
import { useBotServer } from "@/hooks/use-bot-server";
import { useCssVariable } from "@/hooks/use-css-variable";

import { BotMenu } from "./bot-menu";
import { SwipeDismissLayer } from "./swipe-row";
import { Text } from "@/components/ui/text";

/** The space at each side of the tiles: the inset of the bot list and the inset of the strip. A name then starts where the group headings start. */
const STRIP_INSET = 10 + 6;

/** A pinned bot's tile: its character over its name, with the dot of a bot that needs the operator or the spinner of a working bot. */
function PinnedTile({ bot, width }: { bot: BotSummary; width: number }) {
  const botServer = useBotServer(bot.id);
  const mutedForeground = useCssVariable("--muted-foreground");
  // The same rule as a row: the dot wins over the spinner, and an offline bot shows its icon only.
  const dotShown = needsOperator(bot) && !botServer.offline;
  const spinnerShown = bot.status === "working" && !dotShown && !botServer.offline;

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
          {bot.muted && (
            <View accessibilityLabel="Muted" className="absolute top-2.5 left-2.5">
              <BellOff size={12} color={mutedForeground} />
            </View>
          )}
          {/* An offline bot cannot answer, so the offline icon takes the place of the dot. */}
          {botServer.offline && (
            <View className="absolute top-2.5 right-2.5">
              <MonitorOff size={14} color={mutedForeground} />
            </View>
          )}
          {dotShown && (
            <View className="absolute top-2.5 right-2.5 size-2 rounded-full bg-attention" />
          )}
          {spinnerShown && (
            <View className="absolute top-2 right-2">
              <Spinner size={12} />
            </View>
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
