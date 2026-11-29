import { scheduleRule } from "@clots/client-runtime";
import { formatClock, formatNextDay } from "@clots/client-runtime";
import type { Schedule } from "@clots/contracts";
import { CirclePause, Clock, Copy } from "lucide-react-native";
import { Pressable, View } from "react-native";
import { Switch } from "@/components/ui/switch";
import { Text } from "@/components/ui/text";
import { useCssVariable } from "@/hooks/use-css-variable";
import { translucent } from "@/utils/translucent";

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

  const muted = useCssVariable("--muted");
  const mutedForeground = useCssVariable("--muted-foreground");
  // The pane of a clone shows only its own routine, so it needs no sign of where the routine runs.
  const PlaceIcon = schedule.place === "clone" && !readOnly ? Copy : Clock;
  const Icon = schedule.paused ? CirclePause : PlaceIcon;

  return (
    <View
      className="min-h-11 flex-row items-center gap-2 rounded-xl pr-2.5"
      style={{ backgroundColor: translucent(muted, 0.6) }}
    >
      <Pressable
        accessibilityRole="button"
        disabled={readOnly}
        onPress={onEdit}
        className="min-w-0 flex-1 flex-row items-center gap-2.5 rounded-xl py-2 pl-2.5 active:opacity-70"
      >
        <Icon size={18} color={mutedForeground} opacity={schedule.paused ? 0.5 : 1} />
        <View className="min-w-0 flex-1 gap-px">
          <Text
            numberOfLines={1}
            className={`text-[15px] text-foreground ${schedule.paused ? "opacity-50" : ""}`}
          >
            {schedule.prompt}
          </Text>
          <Text numberOfLines={1} className="text-[13px] text-muted-foreground">
            {when}
          </Text>
        </View>
      </Pressable>
      {!readOnly && (
        <Switch
          accessibilityLabel="Runs"
          value={!schedule.paused}
          onValueChange={(runs) => onPausedChange(!runs)}
        />
      )}
    </View>
  );
}
