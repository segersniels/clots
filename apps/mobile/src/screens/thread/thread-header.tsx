import type { BotSummary } from "@clots/contracts";
import { Link } from "expo-router";
import { GlassView, isLiquidGlassAvailable } from "expo-glass-effect";
import { Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import Animated from "react-native-reanimated";

import { Character } from "@/components/character";
import { useCssVariable } from "@/hooks/use-css-variable";
import { useReduceTransparency } from "@/hooks/use-reduce-transparency";
import { useStore } from "@/hooks/use-store";
import { server } from "@/utils/server";
import { translucent } from "@/utils/translucent";
import { Text } from "@/components/ui/text";

/** The round buttons at the two ends of the header, and the space between each one and the title. */
const HEADER_SIDE_ROOM = 2 * (16 + 44 + 8);

/**
 * Shows who the thread is with: the character and the name, in a pill on the glass of the header
 * buttons. The character shows what the bot does. A press opens the details of the bot.
 */
export function ThreadTitle({ botId }: { botId: string }) {
  const current = useStore(server);
  const bots = useStore(current!.client.bots);
  const bot = bots.find((other) => other.id === botId);

  // The bot list is still on its way after a cold start on this route, or the bot was deleted.
  if (bot === undefined) {
    return null;
  }

  return <BotPill bot={bot} />;
}

/** Shows the character and the name of the bot in a pill. */
function BotPill({ bot }: { bot: BotSummary }) {
  const { width } = useWindowDimensions();
  const reduceTransparency = useReduceTransparency();
  const glass = isLiquidGlassAvailable() && !reduceTransparency;
  const foreground = useCssVariable("--foreground");

  return (
    <Link href={{ pathname: "/bots/[botId]/details", params: { botId: bot.id } }} asChild>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={bot.name}
        accessibilityHint="Opens the details"
        pressRetentionOffset={12}
      >
        {({ pressed }) => (
          <Animated.View
            // The pill is as wide as its content, also where the header gives its title all the room.
            className={`min-h-11 self-center overflow-hidden rounded-full ${glass ? "" : "bg-popover"}`}
            style={{
              maxWidth: width - HEADER_SIDE_ROOM,
              // Without the glass of iOS 26, the pill has the surface of the message field.
              borderWidth: glass ? 0 : 1,
              borderColor: translucent(foreground, 0.1),
              transform: [{ scale: pressed ? 0.97 : 1 }],
              transitionProperty: "transform",
              transitionDuration: 100,
              transitionTimingFunction: "ease-out",
            }}
          >
            {glass && <GlassView glassEffectStyle="regular" style={StyleSheet.absoluteFill} />}
            <View className="min-h-11 flex-row items-center gap-2 px-3">
              <Character shape={bot.shape} color={bot.color} mood={bot.status} size={24} />
              <Text numberOfLines={1} className="shrink text-base font-medium text-foreground">
                {bot.name}
              </Text>
            </View>
          </Animated.View>
        )}
      </Pressable>
    </Link>
  );
}
