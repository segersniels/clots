import { scheduleRule } from "@clots/client-runtime";
import { formatClock, formatNextDay } from "@clots/client-runtime";
import type { Schedule } from "@clots/contracts";
import { Host, Switch } from "@expo/ui";
import { Pressable, View } from "react-native";
import { Text } from "@/components/ui/text";

/**
 * Shows one routine as a filled row: its prompt, and its next run or its paused state. A press opens
 * the editor, and the switch pauses or resumes the routine. In a clone, the row only shows the
 * routine, because the bot that the clone mirrors owns it.
 */
export function RoutineRow({
  schedule,
  readOnly,
  onEdit,
  onPausedChange,
}: {
  schedule: Schedule;
  readOnly: boolean;
  onEdit: () => void;
  onPausedChange: (paused: boolean) => void;
}) {
  // The next run comes first, so a narrow row cuts off the rule and not the next run.
  const rule = scheduleRule(schedule.cron);
  const when = schedule.paused
    ? `Paused · ${rule.charAt(0).toUpperCase()}${rule.slice(1)}`
    : `${formatNextDay(schedule.nextRunAt)}, ${formatClock(schedule.nextRunAt)} · ${rule}`;

  return (
    <View className="flex-row items-center gap-2 rounded-xl bg-muted/60 pr-2.5">
      <Pressable
        accessibilityRole="button"
        disabled={readOnly}
        onPress={onEdit}
        className="min-w-0 flex-1 gap-px rounded-xl py-2 pl-3 active:bg-muted"
      >
        <Text
          numberOfLines={1}
          className={`text-base text-foreground ${schedule.paused ? "opacity-50" : ""}`}
        >
          {schedule.prompt}
        </Text>
        <Text numberOfLines={1} className="text-[13px] text-muted-foreground">
          {when}
        </Text>
      </Pressable>
      {!readOnly && (
        <Host matchContents>
          <Switch value={!schedule.paused} onValueChange={(runs) => onPausedChange(!runs)} />
        </Host>
      )}
    </View>
  );
}
