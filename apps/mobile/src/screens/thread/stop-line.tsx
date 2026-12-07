import { formatDuration, type ClotsClient } from "@clots/client-runtime";
import type { BotId, ThreadLiveState } from "@clots/contracts";
import { CircleStop, TriangleAlert } from "lucide-react-native";
import { useState } from "react";
import { useColorScheme, View } from "react-native";
import Animated, { FadeIn, ReduceMotion } from "react-native-reanimated";

import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { useCssVariable } from "@/hooks/use-css-variable";
import { useMountEffect } from "@/hooks/use-mount-effect";

import { TASK_LINE_MS } from "./task-line";

/** The amber of a warning, as the web client shows it in each theme. */
const WARNING = { light: "#d97706", dark: "#fbbf24" };

/** Shows the time since a moment, and counts on each second. */
function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(Date.now);

  useMountEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);

    return () => clearInterval(timer);
  });

  return (
    <Text className="text-[13px] text-muted-foreground tabular-nums">
      {formatDuration(now - since)}
    </Text>
  );
}

/**
 * Shows a Stop that has not finished above the dock, with the time since Stop, as the web client
 * does. When processes of the bot still run after Stop closed its session, the line offers Force
 * stop. A stuck process ignores Stop.
 */
export function StopLine({
  client,
  botId,
  stop,
}: {
  client: ClotsClient;
  botId: BotId;
  stop: ThreadLiveState["stop"];
}) {
  const foreground = useCssVariable("--foreground");
  const warning = useColorScheme() === "dark" ? WARNING.dark : WARNING.light;
  const [forcing, setForcing] = useState(false);

  // A new Stop that does not answer gets its own Force stop.
  if (stop?.state !== "unresponsive" && forcing) {
    setForcing(false);
  }

  if (stop === undefined || stop === null) {
    return null;
  }

  const unresponsive = stop.state === "unresponsive";

  return (
    <Animated.View
      entering={FadeIn.duration(TASK_LINE_MS).reduceMotion(ReduceMotion.System)}
      className="min-h-9 flex-row items-center gap-2"
    >
      {unresponsive ? (
        <TriangleAlert size={14} color={warning} />
      ) : (
        <CircleStop size={14} color={foreground} />
      )}
      <View className="shrink flex-1">
        <Text className="text-[13px] text-foreground">
          {unresponsive ? "Not responding to Stop" : "Stopping"}
        </Text>
        {unresponsive && (
          <Text numberOfLines={1} className="text-[13px] text-muted-foreground">
            Force stop kills its processes.
          </Text>
        )}
      </View>
      <Elapsed since={stop.requestedAt} />
      {unresponsive && (
        <Button
          variant="outline"
          disabled={forcing}
          onPress={() => {
            setForcing(true);
            void client.forceStopBot(botId);
          }}
        >
          {forcing ? "Force stopping…" : "Force stop"}
        </Button>
      )}
    </Animated.View>
  );
}
