import type { BotSummary } from "@clots/contracts";
import { useRouter } from "expo-router";
import { Bot, Terminal } from "lucide-react-native";
import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";

import { SheetRow, SheetRows } from "@/components/ui/sheet";
import { Text } from "@/components/ui/text";
import { useCssVariable } from "@/hooks/use-css-variable";
import { useStore } from "@/hooks/use-store";
import type { Server } from "@/utils/server";

/**
 * Lists the work of the bot in the background in a sheet over the thread, as the web client lists
 * it under the pill of the header. The button of a row stops that task. The sheet closes when the
 * last task ends.
 */
export function TasksSheet({ server: { client }, bot }: { server: Server; bot: BotSummary }) {
  const router = useRouter();
  const { tasks } = useStore(client.thread(bot.id)).live;
  const [stopping, setStopping] = useState<ReadonlySet<string>>(new Set());
  const mutedForeground = useCssVariable("--muted-foreground");
  const foreground = useCssVariable("--foreground");
  const done = tasks.length === 0;

  // The sheet has nothing left to show once the last task ends.
  useEffect(() => {
    if (done) {
      router.back();
    }
  }, [done, router]);

  return (
    <SheetRows>
      {tasks.map((task) => {
        const TaskIcon = task.kind === "agent" ? Bot : Terminal;

        return (
          <SheetRow key={task.id}>
            <TaskIcon size={18} color={mutedForeground} />
            <Text numberOfLines={1} className="flex-1 text-base text-foreground">
              {task.description}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Stop ${task.description}`}
              disabled={stopping.has(task.id)}
              onPress={() => {
                setStopping((current) => new Set(current).add(task.id));
                void client.stopTask(bot.id, task.id);
              }}
              hitSlop={8}
              className={`size-7 items-center justify-center rounded-full bg-secondary active:opacity-70 ${stopping.has(task.id) ? "opacity-50" : ""}`}
            >
              <View className="size-2.5 rounded-[2px]" style={{ backgroundColor: foreground }} />
            </Pressable>
          </SheetRow>
        );
      })}
    </SheetRows>
  );
}
