import type { BackgroundTask, BotId } from "@clots/contracts";
import { isLiquidGlassAvailable } from "expo-glass-effect";
import { Link, Stack } from "expo-router";
import { useState } from "react";
import { Pressable } from "react-native";
import Animated, { FadeIn, ReduceMotion } from "react-native-reanimated";

import { Spinner } from "@/components/ui/spinner";
import { Text } from "@/components/ui/text";
import { useMountEffect } from "@/hooks/use-mount-effect";

/** How long the pill takes to fade in or out. */
const FADE_MS = 150;

/** Tells when the fade of the pill is over, so the header gets the room of the pill back. */
function AfterFade({ onDone }: { onDone: () => void }) {
  useMountEffect(() => {
    const timer = setTimeout(onDone, FADE_MS);

    return () => clearTimeout(timer);
  });

  return null;
}

/**
 * Shows the work of the bot in the background as a pill at the end of the thread header, as the
 * web client does. A press opens the list of the tasks. Without tasks, the pill fades out.
 */
export function TasksPill({
  botId,
  tasks,
}: {
  botId: BotId;
  tasks: ReadonlyArray<BackgroundTask>;
}) {
  const running = tasks.length > 0;
  // The pill keeps its last number while it fades out.
  const [lastCount, setLastCount] = useState(tasks.length);
  if (running && lastCount !== tasks.length) {
    setLastCount(tasks.length);
  }

  const [mounted, setMounted] = useState(running);
  if (running && !mounted) {
    setMounted(true);
  }

  if (!mounted) {
    return <Stack.Screen options={{ headerRight: () => null }} />;
  }

  return (
    <>
      {!running && <AfterFade onDone={() => setMounted(false)} />}
      <Stack.Screen
        options={{
          headerRight: () => (
            <Link href={{ pathname: "/bots/[botId]/tasks", params: { botId } }} asChild>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${lastCount} running in the background`}
                disabled={!running}
                hitSlop={6}
              >
                <Animated.View
                  entering={FadeIn.duration(FADE_MS).reduceMotion(ReduceMotion.System)}
                  // The header of iOS 26 puts the pill on its own glass.
                  className={`h-9 flex-row items-center gap-2 rounded-full px-2.5 ${isLiquidGlassAvailable() ? "" : "bg-secondary"}`}
                  style={{
                    opacity: running ? 1 : 0,
                    transitionProperty: "opacity",
                    transitionDuration: FADE_MS,
                  }}
                >
                  <Spinner size={16} />
                  <Text className="text-sm font-medium text-foreground tabular-nums">
                    {lastCount}
                  </Text>
                </Animated.View>
              </Pressable>
            </Link>
          ),
        }}
      />
    </>
  );
}
