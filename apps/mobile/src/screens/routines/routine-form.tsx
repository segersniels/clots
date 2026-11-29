import {
  CUSTOM_SCHEDULE,
  DEFAULT_SCHEDULE,
  SCHEDULE_PRESETS,
  isTooManyClones,
} from "@clots/client-runtime";
import type { ClotsClient } from "@clots/client-runtime";
import type { BotSummary, RoutinePlace, Schedule } from "@clots/contracts";
import { useState } from "react";
import { View } from "react-native";

import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import { useCssVariable } from "@/hooks/use-css-variable";
import { Text, TextInput } from "@/components/ui/text";

/** Styles a text field of the form. */
const FIELD = "rounded-xl bg-muted text-[15px] text-foreground";

/** Styles the trigger of a choice of the form as one of its fields. */
const CHOICE_TRIGGER = "h-11 justify-between bg-muted px-3 rounded-xl";

/** Styles the name above a choice of the form. */
const CHOICE_LABEL = "text-[13px] text-muted-foreground";

/**
 * Adds a routine, or edits one with `schedule`. Its schedule is a preset or a custom cron
 * expression.
 */
export function RoutineForm({
  client,
  bot,
  schedule,
  onDone,
  onDelete,
}: {
  client: ClotsClient;
  bot: BotSummary;
  schedule: Schedule | undefined;
  onDone: () => void;
  onDelete: () => void;
}) {
  const placeholder = useCssVariable("--muted-foreground");
  const isPreset = SCHEDULE_PRESETS.some((preset) => preset.value === schedule?.cron);
  const [prompt, setPrompt] = useState(schedule?.prompt ?? "");
  const [preset, setPreset] = useState(() => {
    if (schedule === undefined) {
      return DEFAULT_SCHEDULE;
    }

    return isPreset ? schedule.cron : CUSTOM_SCHEDULE;
  });
  const [customCron, setCustomCron] = useState(
    schedule !== undefined && !isPreset ? schedule.cron : "",
  );
  const [place, setPlace] = useState<RoutinePlace>(schedule?.place ?? "here");
  const [invalidCron, setInvalidCron] = useState(false);
  const [tooManyClones, setTooManyClones] = useState(false);
  const [saving, setSaving] = useState(false);
  const cron = preset === CUSTOM_SCHEDULE ? customCron.trim() : preset;
  // An edit that changes nothing would only restart the schedule, so Save waits for a change.
  const changed =
    schedule === undefined ||
    prompt.trim() !== schedule.prompt ||
    cron !== schedule.cron ||
    place !== schedule.place;
  const canSave =
    prompt.trim() !== "" && cron !== "" && changed && !invalidCron && !tooManyClones && !saving;

  const save = async () => {
    setSaving(true);

    try {
      if (schedule === undefined) {
        await client.createSchedule(bot.id, cron, prompt.trim(), place);
      } else {
        await client.updateSchedule(schedule.id, cron, prompt.trim(), place);
      }

      onDone();
    } catch (error) {
      // The server rejects a cron expression that it cannot parse, and a clone past the limit.
      if (isTooManyClones(error)) {
        setTooManyClones(true);
      } else {
        setInvalidCron(true);
      }

      setSaving(false);
    }
  };

  return (
    <View className="gap-3 rounded-xl border border-border p-3">
      <Text className="text-base font-medium text-foreground">
        {schedule === undefined ? "New routine" : "Edit routine"}
      </Text>

      <TextInput
        accessibilityLabel="Routine prompt"
        value={prompt}
        onChangeText={setPrompt}
        placeholder={`What should ${bot.name} do?`}
        placeholderTextColor={placeholder}
        multiline
        autoFocus={schedule === undefined}
        className={`max-h-56 min-h-20 ${FIELD}`}
        // Android ignores the padding classes on a text field, so the padding is a style.
        style={{ paddingHorizontal: 12, paddingVertical: 10, textAlignVertical: "top" }}
      />

      <View className="gap-1">
        <Text className={CHOICE_LABEL}>Schedule</Text>
        <Select
          value={preset}
          onValueChange={(value) => {
            setPreset(value);
            setInvalidCron(false);
          }}
        >
          <SelectTrigger accessibilityLabel="Schedule" className={CHOICE_TRIGGER}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {SCHEDULE_PRESETS.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
            <SelectItem value={CUSTOM_SCHEDULE}>Custom…</SelectItem>
          </SelectContent>
        </Select>
      </View>

      {preset === CUSTOM_SCHEDULE && (
        <TextInput
          accessibilityLabel="Cron expression"
          value={customCron}
          onChangeText={(text) => {
            setCustomCron(text);
            setInvalidCron(false);
          }}
          placeholder="0 9 * * *"
          placeholderTextColor={placeholder}
          autoFocus
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          className={`font-mono ${FIELD}`}
          style={{ paddingHorizontal: 12, paddingVertical: 8 }}
        />
      )}

      {invalidCron && (
        <Text className="text-[13px] text-foreground">The server cannot read this schedule.</Text>
      )}

      <View className="gap-1">
        <Text className={CHOICE_LABEL}>Runs in</Text>
        <Select
          value={place}
          onValueChange={(value) => {
            setPlace(value);
            setTooManyClones(false);
          }}
        >
          <SelectTrigger accessibilityLabel="Runs in" className={CHOICE_TRIGGER}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="here">This conversation</SelectItem>
            <SelectItem value="clone">{`A clone of ${bot.name}`}</SelectItem>
          </SelectContent>
        </Select>
      </View>

      {tooManyClones && (
        <Text className="text-[13px] text-foreground">
          {bot.name} has the most clones already. Delete one, or run the routine here.
        </Text>
      )}

      <View className="flex-row items-center justify-end gap-2">
        {schedule !== undefined && (
          <View className="mr-auto">
            <Button variant="outline" onPress={onDelete}>
              Delete
            </Button>
          </View>
        )}
        <Button variant="outline" onPress={onDone}>
          Cancel
        </Button>
        <Button disabled={!canSave} onPress={() => void save()}>
          {schedule === undefined ? "Add routine" : "Save"}
        </Button>
      </View>
    </View>
  );
}
