import type { BotSummary } from "@clots/contracts";
import { Link, useRouter } from "expo-router";
import { ArrowLeft } from "lucide-react-native";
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

/** The size of the character in the header, as large as the avatar of a ChatGPT chat. */
const CHARACTER_SIZE = 64;

/**
 * Puts the middle of the character level with the back button. The title is higher than the bar: iOS
 * centers it in the bar, and Android puts its top at the top of the 56 pt bar.
 */
const CHARACTER_TOP = process.env.EXPO_OS === "ios" ? 22 : 28 - CHARACTER_SIZE / 2;

/**
 * How far the name pill reaches below the bar of the header, where the thread keeps room for it. On
 * iOS it is half the character, and on Android a little less.
 */
export const TITLE_OVERHANG = CHARACTER_SIZE / 2;

/**
 * Lifts the character off the content that scrolls under the header. iOS draws the shadow from the
 * shape of the character, and Android needs the filter for it.
 */
const CHARACTER_SHADOW = {
  shadowColor: "#000000",
  shadowOpacity: 0.12,
  shadowRadius: 3,
  shadowOffset: { width: 0, height: 2 },
  filter: "drop-shadow(0px 2px 3px rgba(0, 0, 0, 0.12))",
} as const;

/**
 * Shows who the thread is with: the character on top, and the name in a small pill on the glass of the
 * header buttons. The character shows what the bot does. A press opens the details of the bot.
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

/** Shows the character of the bot, and its name in a small pill that overlaps the feet of the character. */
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
            className="items-center self-center"
            style={{
              // A margin, because Android lifts the character above the top of the title.
              marginTop: CHARACTER_TOP,
              maxWidth: width - HEADER_SIDE_ROOM,
              transform: [{ scale: pressed ? 0.97 : 1 }],
              transitionProperty: "transform",
              transitionDuration: 100,
              transitionTimingFunction: "ease-out",
            }}
          >
            <View style={CHARACTER_SHADOW}>
              <Character
                shape={bot.shape}
                color={bot.color}
                mood={bot.status}
                size={CHARACTER_SIZE}
              />
            </View>
            <View
              // The pill is as wide as the name, also where the header gives its title all the room.
              className={`-mt-1.5 h-7 max-w-full justify-center overflow-hidden rounded-full px-2.5 ${glass ? "" : "bg-popover"}`}
              style={{
                // Without the glass of iOS 26, the pill has the surface of the message field.
                borderWidth: glass ? 0 : 1,
                borderColor: translucent(foreground, 0.1),
              }}
            >
              {glass && <GlassView glassEffectStyle="regular" style={StyleSheet.absoluteFill} />}
              <Text numberOfLines={1} className="text-sm font-medium text-foreground">
                {bot.name}
              </Text>
            </View>
          </Animated.View>
        )}
      </Pressable>
    </Link>
  );
}

/**
 * Shows the back button of the thread on Android. The messages scroll behind the header, so the
 * arrow stands on a round surface, as the glass buttons of the iOS header do.
 */
export function ThreadBackButton() {
  const router = useRouter();
  const foreground = useCssVariable("--foreground");

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Back"
      onPress={() => router.back()}
      className="size-11 items-center justify-center rounded-full bg-popover active:bg-accent"
      // The edge is the one of the name pill without glass.
      style={{ borderWidth: 1, borderColor: translucent(foreground, 0.1) }}
    >
      <ArrowLeft size={22} color={foreground} />
    </Pressable>
  );
}
