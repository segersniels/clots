import {
  CUSTOM_SCHEDULE,
  DEFAULT_SCHEDULE,
  SCHEDULE_PRESETS,
  hasErrorTag,
  isTooManyClones,
} from "@clots/client-runtime";
import type { ClotsClient } from "@clots/client-runtime";
import type { BotSummary, RoutinePlace, Schedule } from "@clots/contracts";
import { useState } from "react";
import { Alert } from "react-native";

import { ReferencePickerDock } from "@/components/reference-picker";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetAction,
  SheetBody,
  SheetClose,
  SheetDestructive,
  SheetField,
  SheetHeader,
  SheetInput,
  SheetReferenceArea,
  SheetTitle,
  useDiscardGuard,
} from "@/components/ui/sheet";
import { Text } from "@/components/ui/text";
import { useCssVariable } from "@/hooks/use-css-variable";
import { useReferencePicker } from "@/hooks/use-reference-picker";
import { useStore } from "@/hooks/use-store";
import { translucent } from "@/utils/translucent";

/** Styles the trigger of a choice of the form as one of its fields. */
const CHOICE_TRIGGER = "h-auto min-h-11 rounded-xl px-3.5";

/**
 * Adds a routine in a sheet, or edits one with `schedule`. Its schedule is a preset or a custom
 * cron expression.
 */
export function RoutineForm({
  client,
  bot,
  schedule,
}: {
  client: ClotsClient;
  bot: BotSummary;
  schedule: Schedule | undefined;
}) {
  const bots = useStore(client.bots);
  const projects = useStore(client.projects);
  const skills = useStore(client.skills(bot.id));
  const muted = useCssVariable("--muted");
  const fieldFill = { backgroundColor: translucent(muted, 0.6) };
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
  const [saveFailed, setSaveFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [closing, setClosing] = useState(false);
  const picker = useReferencePicker({
    skills,
    bots,
    projects,
    botId: bot.id,
    projectId: bot.projectId,
    text: prompt,
    onChangeText: setPrompt,
  });
  const cron = preset === CUSTOM_SCHEDULE ? customCron.trim() : preset;
  // An edit that changes nothing would only restart the schedule, so Save waits for a change.
  const changed =
    schedule === undefined
      ? prompt.trim() !== ""
      : prompt.trim() !== schedule.prompt || cron !== schedule.cron || place !== schedule.place;

  useDiscardGuard(changed && !closing);

  const canSave =
    prompt.trim() !== "" && cron !== "" && changed && !invalidCron && !tooManyClones && !saving;

  const save = async () => {
    setSaving(true);
    setSaveFailed(false);

    try {
      if (schedule === undefined) {
        await client.createSchedule(bot.id, cron, prompt.trim(), place);
      } else {
        await client.updateSchedule(schedule.id, cron, prompt.trim(), place);
      }

      setClosing(true);
    } catch (error) {
      // The server rejects a cron expression that it cannot parse, and a clone past the limit.
      if (isTooManyClones(error)) {
        setTooManyClones(true);
      } else if (hasErrorTag(error, "InvalidCron")) {
        setInvalidCron(true);
      } else {
        setSaveFailed(true);
      }

      setSaving(false);
    }
  };

  const confirmDelete = (deleted: Schedule) => {
    // The clone that runs the routine goes with it, so the confirmation names it.
    const runnerName = bots.find((other) => other.id === deleted.runnerId)?.name;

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
            void client.deleteSchedule(deleted.id);
            setClosing(true);
          },
        },
      ],
    );
  };

  return (
    <Sheet form>
      {/* The sheet closes after the guard knows that the changes are saved or deleted. */}
      {closing && <SheetClose />}
      <SheetHeader
        right={
          <SheetAction disabled={!canSave} onPress={() => void save()}>
            {schedule === undefined ? "Add routine" : "Save"}
          </SheetAction>
        }
      >
        <SheetTitle>{schedule === undefined ? "New routine" : "Edit routine"}</SheetTitle>
      </SheetHeader>
      <SheetBody>
        <SheetField label="Prompt">
          <SheetReferenceArea
            accessibilityLabel="Routine prompt"
            value={prompt}
            onChangeText={setPrompt}
            {...picker.fieldProps}
            placeholder={`What should ${bot.name} do?`}
            minHeight={88}
          />
        </SheetField>

        <SheetField label="Schedule">
          <Select
            value={preset}
            onValueChange={(value) => {
              setPreset(value);
              setInvalidCron(false);
            }}
          >
            <SelectTrigger
              accessibilityLabel="Schedule"
              fillsWidth
              className={CHOICE_TRIGGER}
              style={fieldFill}
            >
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
          {preset === CUSTOM_SCHEDULE && (
            <SheetInput
              accessibilityLabel="Cron expression"
              value={customCron}
              onChangeText={(text) => {
                setCustomCron(text);
                setInvalidCron(false);
              }}
              placeholder="0 9 * * *"
              autoCapitalize="none"
              autoCorrect={false}
              spellCheck={false}
            />
          )}
          {invalidCron && (
            <Text accessibilityRole="alert" className="px-1 text-sm text-destructive">
              The server cannot read this schedule.
            </Text>
          )}
        </SheetField>

        <SheetField label="Runs in">
          <Select
            value={place}
            onValueChange={(value) => {
              setPlace(value);
              setTooManyClones(false);
            }}
          >
            <SelectTrigger
              accessibilityLabel="Runs in"
              fillsWidth
              className={CHOICE_TRIGGER}
              style={fieldFill}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="here">This conversation</SelectItem>
              <SelectItem value="clone">{`A clone of ${bot.name}`}</SelectItem>
            </SelectContent>
          </Select>
          {tooManyClones && (
            <Text accessibilityRole="alert" className="px-1 text-sm text-destructive">
              {bot.name} has the most clones already. Delete one, or run the routine here.
            </Text>
          )}
          {saveFailed && (
            <Text accessibilityRole="alert" className="px-1 text-sm text-destructive">
              The server did not save this routine. Try again.
            </Text>
          )}
        </SheetField>

        {schedule !== undefined && (
          <SheetDestructive onPress={() => confirmDelete(schedule)}>Delete</SheetDestructive>
        )}
      </SheetBody>
      <ReferencePickerDock picker={picker} />
    </Sheet>
  );
}
