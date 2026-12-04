import type { BackgroundTask, BotId } from "@clots/contracts";
import { Link } from "expo-router";
import { ChevronRight } from "lucide-react-native";
import { useState } from "react";
import { Pressable } from "react-native";
import Animated, { FadeIn, ReduceMotion } from "react-native-reanimated";

import { Text } from "@/components/ui/text";
import { useCssVariable } from "@/hooks/use-css-variable";
import { useMountEffect } from "@/hooks/use-mount-effect";

/** How long the line takes to fade in or out, and the cards above it to move. */
export const TASK_LINE_MS = 150;

/** Tells when the fade of the line is over, so the cards get the room of the line back. */
function AfterFade({ onDone }: { onDone: () => void }) {
  useMountEffect(() => {
    const timer = setTimeout(onDone, TASK_LINE_MS);

    return () => clearTimeout(timer);
  });

  return null;
}

/**
 * Shows the work of the bot in the background as one line above the dock, as the web client does.
 * A press opens the list of the tasks, where each task has its stop button. Without tasks, the line
 * fades out.
 */
export function TaskLine({ botId, tasks }: { botId: BotId; tasks: ReadonlyArray<BackgroundTask> }) {
  const foreground = useCssVariable("--foreground");
  const running = tasks.length > 0;
  // The line keeps its last tasks while it fades out.
  const [shownTasks, setShownTasks] = useState(tasks);
  if (running && shownTasks !== tasks) {
    setShownTasks(tasks);
  }

  const [mounted, setMounted] = useState(running);
  if (running && !mounted) {
    setMounted(true);
  }

  if (!mounted) {
    return null;
  }

  const count = shownTasks.length;
  const noun = count === 1 ? "task" : "tasks";

  return (
    <>
      {!running && <AfterFade onDone={() => setMounted(false)} />}
      <Link href={{ pathname: "/bots/[botId]/tasks", params: { botId } }} asChild>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Running ${count} background ${noun}`}
          disabled={!running}
          // The line is as high as its text, so the touch area reaches 44 points.
          hitSlop={{ top: 13, bottom: 13 }}
        >
          {/* The fade in and the fade out are on separate views, so they do not set the same opacity. */}
          <Animated.View entering={FadeIn.duration(TASK_LINE_MS).reduceMotion(ReduceMotion.System)}>
            <Animated.View
              className="flex-row items-center gap-1.5"
              style={{
                opacity: running ? 1 : 0,
                transitionProperty: "opacity",
                transitionDuration: TASK_LINE_MS,
              }}
            >
              <Text className="shrink-0 text-[13px] text-foreground">
                Running {count} {noun}
              </Text>
              <Text numberOfLines={1} className="shrink text-[13px] text-muted-foreground">
                {shownTasks.map((task) => task.description).join(", ")}
              </Text>
              <ChevronRight size={14} color={foreground} />
            </Animated.View>
          </Animated.View>
        </Pressable>
      </Link>
    </>
  );
}
