import type { BotSummary } from "@clots/contracts";
import { MonitorOff } from "lucide-react-native";
import { View } from "react-native";
import Animated, { Easing, FadeOut, ReduceMotion } from "react-native-reanimated";

import { Character } from "@/components/character";
import { Text } from "@/components/ui/text";
import { useCssVariable } from "@/hooks/use-css-variable";

/** Fades the offline thread out when the server comes back. The fade is only opacity, so it stays with reduced motion. */
const BACK_ONLINE = FadeOut.duration(200)
  .easing(Easing.out(Easing.ease))
  .reduceMotion(ReduceMotion.Never);

/**
 * Takes the place of a thread that has nothing to show while the server of the bot is offline, so
 * the screen tells why it is empty. It has the layout of the empty thread after the instructions.
 */
export function OfflineThread({
  bot,
  serverName,
  topRoom,
  bottomRoom,
}: {
  bot: BotSummary;
  serverName: string | undefined;
  /** The room that the header takes over the thread. */
  topRoom: number;
  /** The room that the message field takes over the thread. */
  bottomRoom: number;
}) {
  const mutedForeground = useCssVariable("--muted-foreground");

  return (
    <Animated.View
      exiting={BACK_ONLINE}
      className="flex-1 items-center justify-center px-4"
      style={{ paddingTop: topRoom + 12, paddingBottom: bottomRoom + 12 }}
    >
      <View className="mb-3.5 opacity-50">
        <Character shape={bot.shape} color={bot.color} size={96} />
      </View>
      <Text className="mb-1 text-center text-[20px] font-semibold tracking-[-0.2px] text-foreground">
        {bot.name}
      </Text>
      <View className="flex-row items-center gap-1.5">
        <MonitorOff size={14} color={mutedForeground} />
        <Text className="text-sm text-muted-foreground">Runs on {serverName} · offline</Text>
      </View>
    </Animated.View>
  );
}
