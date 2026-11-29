import type { TraceStep, TraceStepKind } from "@clots/contracts";
import {
  AppWindow,
  Brain,
  FilePen,
  FileText,
  Globe,
  MessageSquare,
  Search,
  Terminal,
  Wrench,
  type LucideIcon,
} from "lucide-react-native";

import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@/components/ui/trace";

/** The icon of each kind of step. A step without a kind, such as one of an older trace, shows the wrench. */
const STEP_ICONS: Readonly<Record<TraceStepKind, LucideIcon>> = {
  command: Terminal,
  read: FileText,
  edit: FilePen,
  search: Search,
  web: Globe,
  browser: AppWindow,
  message: MessageSquare,
  tool: Wrench,
};

/**
 * Shows the tool calls of the bot as one closed summary line, which opens into the steps. The line
 * fades in and out while a step runs, and shows the icon of that step.
 */
export function Steps({
  steps,
  title,
  running,
  runningKind,
}: {
  steps: ReadonlyArray<TraceStep>;
  title: string;
  running: boolean;
  runningKind?: TraceStepKind | undefined;
}) {
  let runningIcon: LucideIcon | undefined;
  if (runningKind !== undefined) {
    runningIcon = STEP_ICONS[runningKind];
  } else if (running) {
    // A running trace without a running step means that the bot thinks.
    runningIcon = Brain;
  }

  const summary = (
    <TraceLine {...(running ? { status: "running" as const } : {})}>
      {runningIcon !== undefined && <TraceIcon icon={runningIcon} />}
      <TraceTitle>{title}</TraceTitle>
    </TraceLine>
  );

  // Before the first tool call, such as while the bot thinks, there is nothing to open.
  if (steps.length === 0) {
    return <Trace>{summary}</Trace>;
  }

  return (
    <Trace>
      <TraceCollapsible>
        <TraceCollapsibleTrigger>{summary}</TraceCollapsibleTrigger>
        <TraceCollapsibleContent>
          <Trace>
            {steps.map((step) => (
              <TraceLine
                key={step.id}
                {...(step.status === "running" ? { status: "running" as const } : {})}
              >
                <TraceIcon icon={STEP_ICONS[step.kind ?? "tool"]} />
                <TraceTitle>{step.title}</TraceTitle>
              </TraceLine>
            ))}
          </Trace>
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  );
}
