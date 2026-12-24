import type { BotSummary, RoutinePlace, Schedule } from "@clots/contracts";
import {
  CirclePauseIcon,
  ClockIcon,
  CopyIcon,
  MessageSquareIcon,
  PlayIcon,
  PlusIcon,
} from "lucide-react";
import { useRef, useState, type FormEvent } from "react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import { client, useStore } from "../client.ts";
import { botsByMention, knownNames, type KnownNames } from "@clots/client-runtime";
import {
  CUSTOM_SCHEDULE,
  DEFAULT_SCHEDULE,
  SCHEDULE_PRESETS,
  hasErrorTag,
  isTooManyClones,
  scheduleRule,
  formatClock,
  formatNextDay,
} from "@clots/client-runtime";
import { CHIP_PICKER_CLASSES, PANE_EMPTY, PANE_LABEL } from "./BotSettings.tsx";
import { Collapse } from "./Collapse.tsx";
import { ComposerField } from "./ComposerField.tsx";
import {
  Dialog,
  DialogFooter,
  DIALOG_CHIP_FIELD,
  DIALOG_FIELD,
  THIN_SCROLLBAR,
} from "./Dialog.tsx";
import { PaneRow, useRemoveWithCollapse } from "./PaneList.tsx";
import { FOOTER_SELECT_TRIGGER } from "./ProjectPicker.tsx";
import { ReferenceText } from "./ReferenceText.tsx";

/**
 * Styles a select in the routine's when-and-where row. The selects share the full row width, and a
 * long value truncates. The value is a block, because the shared trigger makes it a flex line clamp,
 * which cuts the text without an ellipsis.
 */
const ROW_SELECT_TRIGGER = cn(
  FOOTER_SELECT_TRIGGER,
  "min-w-0 flex-1 basis-0 justify-between *:data-[slot=select-value]:block",
);

/** The labels of the select. The menu says "Custom…", because it opens a field, and the button says "Custom". */
const OPTIONS = [...SCHEDULE_PRESETS, { label: "Custom", value: CUSTOM_SCHEDULE }];

/**
 * Adds a routine, or edits one with `schedule`. Its schedule is a preset or a custom cron
 * expression. Escape closes the dialog, and Cmd or Ctrl+Enter saves.
 */
function RoutineForm({
  bot,
  schedule,
  onDone,
}: {
  bot: BotSummary;
  schedule: Schedule | undefined;
  onDone: () => void;
}) {
  const form = useRef<HTMLFormElement>(null);
  const cronField = useRef<HTMLInputElement>(null);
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
  const cron = preset === CUSTOM_SCHEDULE ? customCron.trim() : preset;
  // An edit that changes nothing would only restart the schedule, so Save waits for a change.
  const changed =
    schedule === undefined ||
    prompt.trim() !== schedule.prompt ||
    cron !== schedule.cron ||
    place !== schedule.place;
  const canSave =
    prompt.trim() !== "" && cron !== "" && changed && !invalidCron && !tooManyClones && !saving;
  const places = [
    { value: "here", label: "This conversation", icon: MessageSquareIcon },
    { value: "clone", label: `A clone of ${bot.name}`, icon: CopyIcon },
  ] as const;
  const PlaceIcon = place === "here" ? MessageSquareIcon : CopyIcon;

  const save = async (event: FormEvent) => {
    event.preventDefault();

    if (!canSave) {
      return;
    }

    setSaving(true);
    setSaveFailed(false);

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
      } else if (hasErrorTag(error, "InvalidCron")) {
        setInvalidCron(true);
      } else {
        setSaveFailed(true);
      }

      setSaving(false);
    }
  };

  const choosePreset = (value: string) => {
    setPreset(value);
    setInvalidCron(false);

    // The field opens with the focus, so the operator can type the expression at once.
    if (value === CUSTOM_SCHEDULE) {
      requestAnimationFrame(() => cronField.current?.focus());
    }
  };

  return (
    <form ref={form} onSubmit={save} className="mt-4 flex flex-col">
      <div className="relative">
        <ComposerField
          botId={bot.id}
          label="Routine prompt"
          placeholder={`What should ${bot.name} do?`}
          initialText={prompt}
          onTextChange={setPrompt}
          onSubmit={() => form.current?.requestSubmit()}
          className={`${DIALOG_CHIP_FIELD} ${THIN_SCROLLBAR} max-h-[220px] overflow-y-auto px-0.5 py-1 [&_.tiptap]:min-h-20`}
          pickerClassName={`${CHIP_PICKER_CLASSES} z-10`}
        />
      </div>

      <Collapse open={preset === CUSTOM_SCHEDULE}>
        <Input
          ref={cronField}
          value={customCron}
          onChange={(event) => {
            setCustomCron(event.target.value);
            setInvalidCron(false);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
              form.current?.requestSubmit();
            }
          }}
          placeholder="0 9 * * *"
          aria-label="Cron expression"
          aria-invalid={invalidCron}
          spellCheck={false}
          autoComplete="off"
          className={`mt-2 h-9 px-3 font-mono ${DIALOG_FIELD} text-[13px] md:text-[13px]`}
        />
      </Collapse>

      <div className="mt-3 flex items-center gap-1.5">
        <Select
          items={OPTIONS}
          value={preset}
          onValueChange={(value) => choosePreset(value as string)}
        >
          <SelectTrigger aria-label="Schedule" title="Schedule" className={ROW_SELECT_TRIGGER}>
            <ClockIcon className="text-muted-foreground" />
            <SelectValue className="min-w-0 truncate" />
          </SelectTrigger>
          <SelectContent align="start">
            <SelectGroup>
              {SCHEDULE_PRESETS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectGroup>
            <SelectSeparator />
            <SelectGroup>
              <SelectItem value={CUSTOM_SCHEDULE}>Custom…</SelectItem>
            </SelectGroup>
          </SelectContent>
        </Select>
        <Select
          items={places}
          value={place}
          onValueChange={(value) => {
            setPlace(value as RoutinePlace);
            setTooManyClones(false);
          }}
        >
          <SelectTrigger aria-label="Runs in" title="Runs in" className={ROW_SELECT_TRIGGER}>
            <PlaceIcon className="text-muted-foreground" />
            <SelectValue className="min-w-0 truncate" />
          </SelectTrigger>
          <SelectContent align="start">
            <SelectGroup>
              {places.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </div>

      {tooManyClones && (
        <p className="mt-2 text-[0.8125rem] text-destructive">
          {bot.name} has the most clones already. Delete one, or run the routine here.
        </p>
      )}

      {saveFailed && (
        <p role="alert" className="mt-2 text-[0.8125rem] text-destructive">
          The server did not save this routine. Try again.
        </p>
      )}

      <DialogFooter
        submitLabel={schedule === undefined ? "Add routine" : "Save"}
        disabled={!canSave}
        className="mt-5"
      />
    </form>
  );
}

/**
 * One routine as a filled row. It opens on mount, so a new routine eases in, and it closes before
 * the server deletes it. A click opens the editor. In a clone, the row only shows the routine, because
 * the bot that the clone mirrors owns it.
 */
function RoutineRow({
  schedule,
  known,
  mentionedBots,
  removing,
  readOnly,
  onEdit,
  onRemove,
}: {
  schedule: Schedule;
  known: KnownNames;
  mentionedBots: ReadonlyArray<BotSummary>;
  removing: boolean;
  readOnly: boolean;
  onEdit: () => void;
  onRemove: () => void;
}) {
  // The next run comes first, so the narrow pane cuts off the rule and not the next run.
  const rule = scheduleRule(schedule.cron);
  const when = schedule.paused
    ? `Paused · ${rule.charAt(0).toUpperCase()}${rule.slice(1)}`
    : `${formatNextDay(schedule.nextRunAt)}, ${formatClock(schedule.nextRunAt)} · ${rule}`;
  // The clone's own pane shows only this routine, so it needs no sign of where the routine runs.
  const PlaceIcon = schedule.place === "clone" && !readOnly ? CopyIcon : ClockIcon;
  const Icon = schedule.paused ? CirclePauseIcon : PlaceIcon;

  return (
    <PaneRow
      removing={removing}
      readOnly={readOnly}
      actionsLabel="Routine actions"
      className="transition-colors duration-150 hover:bg-muted"
      menuItems={
        <DropdownMenuItem
          onClick={() => void client.setSchedulePaused(schedule.id, !schedule.paused)}
        >
          {schedule.paused ? <PlayIcon /> : <CirclePauseIcon />}
          {schedule.paused ? "Resume" : "Pause"}
        </DropdownMenuItem>
      }
      onEdit={onEdit}
      onRemove={onRemove}
    >
      <Icon
        className={`row-span-2 size-[17px] text-muted-foreground transition-opacity ${schedule.paused ? "opacity-50" : ""}`}
      />
      <span
        title={schedule.prompt}
        className={`col-start-2 truncate transition-opacity ${schedule.paused ? "opacity-50" : ""}`}
      >
        <ReferenceText text={schedule.prompt} known={known} bots={mentionedBots} />
      </span>
      <span className="col-start-2 row-start-2 truncate text-[0.8125rem] text-muted-foreground tabular-nums">
        {when}
      </span>
    </PaneRow>
  );
}

/**
 * Lists the routines of a bot. The editor opens in a dialog, as the editor of a skill does. A clone
 * only shows the routine that it runs, and hides the section when it runs none.
 */
export function Routines({ bot }: { bot: BotSummary }) {
  const schedules = useStore(client.schedules(bot.id));
  const skills = useStore(client.skills(bot.id));
  const bots = useStore(client.bots);
  const projects = useStore(client.projects);
  const mentionedBots = botsByMention(bots, projects, bot.projectId);
  const known = knownNames(
    skills.map((skill) => skill.name),
    mentionedBots.map((other) => other.name),
  );
  const [editing, setEditing] = useState<{ schedule: Schedule | undefined; round: number } | null>(
    null,
  );
  const [dialogOpen, setDialogOpen] = useState(false);
  const [removing, remove] = useRemoveWithCollapse(client.deleteSchedule);
  const [confirmingDelete, setConfirmingDelete] = useState<Schedule | null>(null);
  const isClone = bot.clonedFrom !== null;
  // The clone that runs the routine goes with it, so the confirmation names it.
  const runnerName = bots.find((other) => other.id === confirmingDelete?.runnerId)?.name;

  const openEditor = (schedule: Schedule | undefined) => {
    setEditing({ schedule, round: (editing?.round ?? 0) + 1 });
    setDialogOpen(true);
  };

  if (isClone && (schedules === null || schedules.length === 0)) {
    return null;
  }

  return (
    <section className="flex flex-col gap-1">
      <div className="flex h-7 items-center justify-between">
        <h2 className={PANE_LABEL}>Routines</h2>
        {!isClone && (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="New routine"
            className="text-muted-foreground"
            onClick={() => openEditor(undefined)}
          >
            <PlusIcon />
          </Button>
        )}
      </div>

      {schedules !== null && schedules.length === 0 && (
        <p className={PANE_EMPTY}>No routines yet.</p>
      )}

      {schedules !== null && schedules.length > 0 && (
        <div className="-mb-1">
          {schedules.map((schedule) => (
            <RoutineRow
              key={schedule.id}
              schedule={schedule}
              known={known}
              mentionedBots={mentionedBots}
              removing={removing.has(schedule.id)}
              readOnly={isClone}
              onEdit={() => openEditor(schedule)}
              onRemove={() => setConfirmingDelete(schedule)}
            />
          ))}
        </div>
      )}

      {/* The dialog is short, so the reference picker can reach past its top edge. */}
      <Dialog
        title={editing?.schedule === undefined ? "New routine" : "Edit routine"}
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        className="overflow-visible sm:max-w-[440px]"
      >
        {editing !== null && (
          <RoutineForm
            key={editing.round}
            bot={bot}
            schedule={editing.schedule}
            onDone={() => setDialogOpen(false)}
          />
        )}
      </Dialog>

      <AlertDialog
        open={confirmingDelete !== null}
        onOpenChange={(open) => !open && setConfirmingDelete(null)}
      >
        <AlertDialogContent size="sm">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this routine?</AlertDialogTitle>
            <AlertDialogDescription>
              {runnerName === undefined
                ? `${bot.name} stops running it. You cannot undo this.`
                : `${bot.name} stops running it, and ${runnerName} is deleted with it. You cannot undo this.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                // The compiler reads `confirmingDelete.id` at render, so the read needs the null check.
                if (confirmingDelete !== null) {
                  remove(confirmingDelete.id);
                }

                setConfirmingDelete(null);
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
