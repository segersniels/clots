import type { BackgroundTask, BotId } from "@clots/contracts";
import { BotIcon, SquareIcon, TerminalIcon } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@/components/ui/trace";
import { useMountEffect } from "@/hooks/use-mount-effect";

import { client, useStore } from "../client.ts";

/** How long a row or the line takes to fade out. */
const FADE_MS = 150;

/** How long the open list takes to close, the same as the height change of the trace content. */
const CLOSE_MS = 200;

interface Row {
  readonly task: BackgroundTask;
  readonly leaving: boolean;
}

/** Keeps the rows in place and marks the ones whose task ended, so they can fade out where they were. New tasks come last. */
const mergeRows = (rows: ReadonlyArray<Row>, tasks: ReadonlyArray<BackgroundTask>): Row[] => [
  ...rows.map((row) => {
    const task = tasks.find((candidate) => candidate.id === row.task.id);

    return { task: task ?? row.task, leaving: task === undefined };
  }),
  ...tasks
    .filter((task) => !rows.some((row) => row.task.id === task.id))
    .map((task) => ({ task, leaving: false })),
];

/** Calls `onDone` once `delayMs` has passed. A new key starts it again, so each change gets its full motion. */
function After({ delayMs, onDone }: { delayMs: number; onDone: () => void }) {
  useMountEffect(() => {
    const timer = setTimeout(onDone, delayMs);

    return () => clearTimeout(timer);
  });

  return null;
}

/** The text of each task line: the color and size of the bot's reply, not the muted trace. */
const LINE = "gap-1.5 text-[0.8125rem] text-foreground";

/**
 * Shows the bot's work in the background as a line above the composer. With two or more tasks, the line
 * opens into one row per task. The stop button of a row stops that task. Without tasks, the line fades out.
 */
export function BackgroundTasks({ botId }: { botId: BotId }) {
  const { tasks } = useStore(client.thread(botId)).live;
  const [rows, setRows] = useState<Row[]>(() => mergeRows([], tasks));
  const [syncedTasks, setSyncedTasks] = useState(tasks);
  const [stopping, setStopping] = useState<ReadonlySet<string>>(new Set());
  const [open, setOpen] = useState(false);
  const [closingList, setClosingList] = useState(false);

  if (syncedTasks !== tasks) {
    setSyncedTasks(tasks);
    setRows(mergeRows(rows, tasks));
  }

  // An open list closes once one task is left, so it turns into the one-task line without a jump.
  const runningCount = rows.filter((row) => !row.leaving).length;
  if (open && runningCount < 2) {
    setOpen(false);
    setClosingList(runningCount === 1);
  }

  if (rows.length === 0) {
    return null;
  }

  // While the last task fades out, the line keeps what it showed.
  const shownTasks = tasks.length > 0 ? tasks : rows.map((row) => row.task);
  const title = `Running ${shownTasks.length} ${shownTasks.length === 1 ? "task" : "tasks"}`;
  const leavingIds = rows
    .filter((row) => row.leaving)
    .map((row) => row.task.id)
    .join(" ");

  const stopButton = ({ task, leaving }: Row) => (
    <Button
      variant="secondary"
      size="icon-xs"
      aria-label={`Stop ${task.description}`}
      disabled={leaving || stopping.has(task.id)}
      className="rounded-full"
      onClick={() => {
        setStopping((current) => new Set(current).add(task.id));
        void client.stopTask(botId, task.id);
      }}
    >
      <SquareIcon className="size-2.5 fill-current" />
    </Button>
  );

  return (
    <div
      className={`flex min-w-0 flex-col pr-2.5 pb-2 pl-1 transition-opacity duration-150 starting:opacity-0 motion-reduce:transition-none ${tasks.length === 0 ? "pointer-events-none opacity-0" : ""}`}
    >
      {/* A row whose task ended goes once its fade is over. */}
      {leavingIds !== "" && (
        <After
          key={leavingIds}
          delayMs={FADE_MS}
          onDone={() => setRows((current) => current.filter((row) => !row.leaving))}
        />
      )}
      {closingList && <After delayMs={CLOSE_MS} onDone={() => setClosingList(false)} />}
      {rows.length === 1 && !closingList ? (
        <div className="flex min-w-0 items-center gap-2">
          <TraceLine className={`flex-1 ${LINE}`}>
            <TraceTitle className="shrink-0">{title}</TraceTitle>
            <span className="min-w-0 truncate text-muted-foreground">
              {rows[0]!.task.description}
            </span>
          </TraceLine>
          {stopButton(rows[0]!)}
        </div>
      ) : (
        <Trace>
          <TraceCollapsible open={open} onOpenChange={setOpen}>
            {/* The height of the one-task line, which has a stop button, so a swap between them does not jump. */}
            <TraceCollapsibleTrigger className="min-h-6 text-foreground">
              <TraceLine className={LINE}>
                <TraceTitle className="shrink-0">{title}</TraceTitle>
                <span className="min-w-0 truncate text-muted-foreground group-hover/trace-collapsible-trigger:text-foreground group-aria-expanded/trace-collapsible-trigger:hidden">
                  {shownTasks.map((task) => task.description).join(", ")}
                </span>
              </TraceLine>
            </TraceCollapsibleTrigger>
            <TraceCollapsibleContent className="pr-0">
              {/* Not a Trace: it makes each row as narrow as its text, so the stop buttons would not line up. */}
              <div className="flex flex-col gap-2">
                {rows.map((row) => (
                  <div
                    key={row.task.id}
                    className={`flex min-w-0 items-center gap-2 transition-opacity duration-150 starting:opacity-0 motion-reduce:transition-none ${row.leaving ? "opacity-0" : ""}`}
                  >
                    <TraceLine className={`flex-1 ${LINE}`}>
                      <TraceIcon className="size-3.5">
                        {row.task.kind === "agent" ? <BotIcon /> : <TerminalIcon />}
                      </TraceIcon>
                      <TraceTitle>{row.task.description}</TraceTitle>
                    </TraceLine>
                    {stopButton(row)}
                  </div>
                ))}
              </div>
            </TraceCollapsibleContent>
          </TraceCollapsible>
        </Trace>
      )}
    </div>
  );
}
