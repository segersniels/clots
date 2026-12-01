import type { BotSummary, Schedule } from "@clots/contracts";
import { useRouter } from "expo-router";
import { View } from "react-native";

import { SheetAddAction, SheetField } from "@/components/ui/sheet";
import { Text } from "@/components/ui/text";
import { useStore } from "@/hooks/use-store";
import type { Server } from "@/utils/server";

import { RoutineRow } from "./routine-row";

/**
 * Lists the routines of a bot as a section of its details. The editor of a routine is a sheet of its own. A clone only shows
 * the routine that it runs.
 */
export function Routines({ server: { client }, bot }: { server: Server; bot: BotSummary }) {
  const router = useRouter();
  const schedules = useStore(client.schedules(bot.id));
  const isClone = bot.clonedFrom !== null;

  const openEditor = (schedule: Schedule | undefined) =>
    router.push({
      pathname: "/bots/[botId]/routine",
      params: { botId: bot.id, ...(schedule === undefined ? {} : { id: schedule.id }) },
    });

  // A clone with no routine has nothing to show, and cannot add one.
  if (isClone && (schedules === null || schedules.length === 0)) {
    return null;
  }

  return (
    <SheetField
      label="Routines"
      action={
        !isClone && (
          <SheetAddAction accessibilityLabel="New routine" onPress={() => openEditor(undefined)} />
        )
      }
    >
      {schedules !== null && schedules.length === 0 && (
        <Text className="px-1 text-sm text-muted-foreground">No routines yet.</Text>
      )}

      {schedules !== null && schedules.length > 0 && (
        <View className="gap-1">
          {schedules.map((schedule) => (
            <RoutineRow
              key={schedule.id}
              schedule={schedule}
              readOnly={isClone}
              onEdit={() => openEditor(schedule)}
              onPausedChange={(paused) => void client.setSchedulePaused(schedule.id, paused)}
            />
          ))}
        </View>
      )}
    </SheetField>
  );
}
