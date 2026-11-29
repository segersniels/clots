import type { BotSummary, Schedule } from "@clots/contracts";
import { useState } from "react";
import { Alert, ScrollView } from "react-native";

import { Button } from "@/components/ui/button";
import { useStore } from "@/hooks/use-store";
import type { Server } from "@/utils/server";

import { RoutineForm } from "./routine-form";
import { RoutineRow } from "./routine-row";
import { Text } from "@/components/ui/text";

/** Marks the editor as open for a routine that does not exist yet. */
const NEW_ROUTINE = "new";

/**
 * Lists the routines of a bot. The editor opens in the list, in the place of the routine that it
 * edits. A clone only shows the routine that it runs.
 */
export function Routines({ server: { client }, bot }: { server: Server; bot: BotSummary }) {
  const schedules = useStore(client.schedules(bot.id));
  const bots = useStore(client.bots);
  const [editingId, setEditingId] = useState<string | null>(null);
  const isClone = bot.clonedFrom !== null;

  const confirmDelete = (schedule: Schedule) => {
    // The clone that runs the routine goes with it, so the confirmation names it.
    const runnerName = bots.find((other) => other.id === schedule.runnerId)?.name;

    Alert.alert(
      "Delete this routine?",
      runnerName === undefined
        ? `${bot.name} stops running it. You cannot undo this.`
        : `${bot.name} stops running it, and ${runnerName} is deleted with it. You cannot undo this.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => {
            setEditingId(null);
            void client.deleteSchedule(schedule.id);
          },
        },
      ],
    );
  };

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      automaticallyAdjustKeyboardInsets
      keyboardShouldPersistTaps="handled"
      className="bg-background"
      contentContainerClassName="gap-1 px-4 py-3"
    >
      {schedules.length === 0 && editingId === null && (
        <Text className="py-2 text-sm text-muted-foreground">No routines yet.</Text>
      )}

      {schedules.map((schedule) =>
        schedule.id === editingId ? (
          <RoutineForm
            key={schedule.id}
            client={client}
            bot={bot}
            schedule={schedule}
            onDone={() => setEditingId(null)}
            onDelete={() => confirmDelete(schedule)}
          />
        ) : (
          <RoutineRow
            key={schedule.id}
            schedule={schedule}
            readOnly={isClone}
            onEdit={() => setEditingId(schedule.id)}
            onPausedChange={(paused) => void client.setSchedulePaused(schedule.id, paused)}
          />
        ),
      )}

      {editingId === NEW_ROUTINE && (
        <RoutineForm
          client={client}
          bot={bot}
          schedule={undefined}
          onDone={() => setEditingId(null)}
          onDelete={() => setEditingId(null)}
        />
      )}

      {!isClone && editingId === null && (
        <Button variant="outline" onPress={() => setEditingId(NEW_ROUTINE)}>
          New routine
        </Button>
      )}
    </ScrollView>
  );
}
