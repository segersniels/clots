import { PreviewCard } from "@base-ui/react/preview-card";
import { Character } from "@clots/character";
import {
  botRows,
  describeDraft,
  formatRecent,
  groupBots,
  groupOrder,
  projectLocations,
  projectServerLabel,
  hasContent,
  moodOf,
  groupClosedKey,
  inboxSections,
  INBOX_SECTION_NAMES,
  needsOperator,
  PERSONAL,
  PINNED,
  type BotRow as Row,
  type InboxSection,
  type ProjectLocation,
  type ProjectGroup,
} from "@clots/client-runtime";
import type { BotId, BotSummary } from "@clots/contracts";
import {
  defaultDropAnimation,
  DndContext,
  DragOverlay,
  useDndContext,
  useDroppable,
  type CollisionDetection,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
  type DraggableSyntheticListeners,
} from "@dnd-kit/core";
import {
  rectSortingStrategy,
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Link, useParams } from "@tanstack/react-router";
import {
  BellOffIcon,
  ChevronDownIcon,
  InboxIcon,
  LoaderCircleIcon,
  MonitorOffIcon,
  PencilLineIcon,
  PlusIcon,
  SearchIcon,
} from "lucide-react";
import {
  lazy,
  Suspense,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { HOVER_CARD, Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useMediaQuery } from "@/hooks/use-media-query";
import { runsOnText, useBotServer } from "@/hooks/use-bot-server";
import { useMountEffect } from "@/hooks/use-mount-effect";
import { setSidebarView, sidebarView } from "@/lib/sidebar-view.ts";
import { readPaneOpen, savePaneOpen } from "@/lib/pane-width";

import { client, servers, useStore } from "../client.ts";
import { useDraft } from "../drafts.ts";
import { forgetDeletedThreads } from "../thread-cache.ts";
import {
  CHARACTER_SIZE,
  DragMirror,
  dragShape,
  useBotDrag,
  useGroupDrag,
  type DragShape,
} from "./bot-list-drag.tsx";
import { groupDropId, groupSortId, isGroupSortId } from "./bot-list-order.ts";
import { BotMenu } from "./BotMenu.tsx";
import { Collapse } from "./Collapse.tsx";
import { AccountMenu } from "./AccountMenu.tsx";
import { UpdatePill, useUpdates } from "./UpdateControl.tsx";
import { ProjectMenu, useProjectRename } from "./ProjectMenu.tsx";
import { useSearchShortcuts, type SearchCommands } from "./search-shortcuts.ts";

/** Loaded on first open so `@base-ui/react/autocomplete` stays out of initial chat load. */
const SearchDialog = lazy(() =>
  import("./SearchDialog.tsx").then((module) => ({ default: module.SearchDialog })),
);

/** Loaded on first open alongside the search chunk. */
const NewDialog = lazy(() =>
  import("./SearchDialog.tsx").then((module) => ({ default: module.NewDialog })),
);

/** Loaded on first open so bot templates and character pickers stay out of initial chat load. */
const NewBotDialog = lazy(() =>
  import("./CreateDialog.tsx").then((module) => ({ default: module.NewBotDialog })),
);

/** Loaded on first open alongside the create dialogs chunk. */
const NewProjectDialog = lazy(() =>
  import("./CreateDialog.tsx").then((module) => ({ default: module.NewProjectDialog })),
);

/** Loaded only when no bots exist yet on narrow viewports. */
const NoBots = lazy(() =>
  import("./CreateDialog.tsx").then((module) => ({ default: module.NoBots })),
);

/** The line of an empty group. It sits on the label line, like the empty lines of the details pane. */
const EMPTY_HINT = "pl-6 text-xs text-muted-foreground/70";

/**
 * The label row of a group: 28 px high, with its text on the label line. The hover background reaches
 * past the line, so its padding moves into a negative margin.
 */
const GROUP_LABEL =
  "-mx-1.5 flex h-7 w-[calc(100%+0.75rem)] items-center rounded-lg text-[0.8125rem]";

/** The window width from which the sidebar shows beside the main area. It matches the Tailwind `md` breakpoint. */
const WIDE_WINDOW = "(min-width: 48rem)";

/** Fades the list in when the operator switches between the project view and the inbox view. */
const VIEW_FADE =
  "transition-opacity duration-150 ease-out starting:opacity-0 motion-reduce:transition-none";

/** Keeps the bot rows apart from each other and from the heading above them. */
const BOT_ROWS = "flex flex-col gap-1 pt-1";

/** A pinned bot's square. The dragged copy takes the same layout over the grid. */
const TILE = "flex aspect-square flex-col items-center justify-center gap-1 rounded-xl px-1";

/** Slides the rows out of the way of a dragged bot, and the dragged copy into its place on the drop. */
const SLIDE = { duration: 250, easing: "cubic-bezier(0.23, 1, 0.32, 1)" };

/**
 * Measures the rows again during a drag, at most each 100 ms. The list moves under the pointer when
 * the pin zone opens or a bot changes its group, and the first measurement does not show that.
 */
const MEASURING = { droppable: { frequency: 100 } };

/** The header of a group starts its drag. */
interface GroupHandle {
  readonly ref: (element: HTMLElement | null) => void;
  readonly listeners: DraggableSyntheticListeners;
}

/** Takes a dragged bot into a group, also when the group is empty or closed. */
function BotDropZone({
  group,
  highlighted,
  children,
}: {
  group: string;
  highlighted: boolean;
  children: ReactNode;
}) {
  const { setNodeRef } = useDroppable({ id: groupDropId(group) });

  return (
    <section
      ref={setNodeRef}
      className={`rounded-xl transition-colors duration-150 ${highlighted ? "bg-sidebar-accent/60 outline-1 outline-ring" : ""}`}
    >
      {children}
    </section>
  );
}

/**
 * Is `true` once the list showed for the first time. A row that mounts later is a new bot or a bot
 * that moved to another project, so it eases in at its new place.
 */
let listHasShown = false;

/** Edits the name of a bot or a project in place. Enter or a click elsewhere saves the name, and Escape keeps the old one. */
function RenameField({
  name: savedName,
  label,
  ref,
  onSave,
  onDone,
  className = "",
}: {
  name: string;
  label: string;
  ref: RefObject<HTMLInputElement | null>;
  onSave: (name: string) => void;
  onDone: () => void;
  className?: string;
}) {
  const [name, setName] = useState(savedName);
  const cancelled = useRef(false);

  const finish = () => {
    const trimmed = name.trim();

    // A bot or a project always has a name, so an empty field keeps the saved one.
    if (!cancelled.current && trimmed !== "" && trimmed !== savedName) {
      onSave(trimmed);
    }

    onDone();
  };

  return (
    <Input
      ref={ref}
      value={name}
      onChange={(event) => setName(event.target.value)}
      onFocus={(event) => event.currentTarget.select()}
      onBlur={finish}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          cancelled.current = true;
        }

        if (event.key === "Enter" || event.key === "Escape") {
          event.currentTarget.blur();
        }
      }}
      aria-label={label}
      className={`-mx-1 h-5 flex-1 rounded-md border-0 px-1 py-0 select-text ${className} md:text-[length:inherit] text-[length:inherit] focus-visible:ring-2 dark:bg-transparent`}
    />
  );
}

/** Where an idle clot looks when it glances down at its draft. */
const DRAFT_GAZE = { x: 0.7, y: 1 };

/** Hides one of the two lines that share the place under the bot name. */
const LINE_HIDDEN = "pointer-events-none translate-y-1 opacity-0 motion-reduce:translate-y-0";

/**
 * Makes a clot glance down at its draft now and then, as if it reads what the operator started.
 * It looks down for a bit more than half of each cycle of about four seconds, while it is mounted.
 */
function DraftGlance({ onGlance }: { onGlance: (glancing: boolean) => void }) {
  useMountEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const lookDown = () => {
      onGlance(true);
      timer = setTimeout(lookUp, 2300);
    };
    const lookUp = () => {
      onGlance(false);
      timer = setTimeout(lookDown, 1900);
    };

    // Each row starts at its own moment, so the clots do not glance in step.
    timer = setTimeout(lookDown, Math.random() * 4200);

    return () => clearTimeout(timer);
  });

  return null;
}

function BotRow({
  bot,
  projectName,
}: {
  bot: BotSummary;
  /** The project in front of the status line, which the inbox view shows, as its rows mix the projects. */
  projectName?: string;
}) {
  const [entersLate] = useState(listHasShown);
  const [renaming, setRenaming] = useState(false);
  const renameField = useRef<HTMLInputElement>(null);
  const openBotId = useParams({ strict: false }).botId;
  const reduceMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const draft = useDraft(bot.id);
  const server = useBotServer(bot.id);

  // A bot that needs the operator keeps its status line. The open bot already shows its draft in the composer.
  const showDraft = hasContent(draft) && bot.id !== openBotId && bot.status !== "waiting";
  // An offline bot can not act on the operator or work, so its icon takes the place of the dot and the spinner.
  const dotShown = needsOperator(bot) && !server.offline;
  // A bot that waits or is unread needs the operator more than a working bot, so the dot wins.
  const spinnerShown = bot.status === "working" && !dotShown && !server.offline;
  const mood = moodOf(bot);

  // An unread reply reads like the name above it, so it catches the eye. A working bot pulses instead.
  const pulses = bot.status === "working" && !showDraft;
  let statusTone = "text-muted-foreground";
  if (pulses) {
    statusTone = "";
  } else if (bot.unread) {
    statusTone = "text-foreground";
  }

  let rowColor: string | undefined;
  if (server.offline) {
    rowColor = bot.id === openBotId ? "var(--sidebar-accent)" : "var(--sidebar)";
  }

  const glanceShown = showDraft && mood === "idle" && !reduceMotion;
  const [glancing, setGlancing] = useState(false);

  useMountEffect(() => {
    listHasShown = true;
  });

  return (
    <BotHoverCard bot={bot} trigger={<div />}>
      <BotMenu bot={bot} onRename={() => setRenaming(true)} renameField={renameField}>
        {/* While the name is in edit, a click in the field must not open the bot. */}
        <Link
          to="/bots/$botId"
          params={{ botId: bot.id }}
          disabled={renaming}
          className={`relative z-1 flex items-center gap-2.5 rounded-xl px-2.5 py-2 transition-[color,opacity,translate] duration-200 ease-out ${
            entersLate
              ? "starting:translate-y-1 starting:opacity-0 motion-reduce:starting:translate-y-0"
              : ""
          }`}
          activeProps={{ className: "bg-sidebar-accent" }}
        >
          {/* An offline bot is dimmed, but its character stays solid on the row's color, so it still hides the start of the clone connector. */}
          <Character
            shape={bot.shape}
            color={bot.color}
            mood={mood}
            size={CHARACTER_SIZE}
            gaze={glanceShown && glancing ? DRAFT_GAZE : undefined}
            dimmedOn={rowColor}
          />
          {glanceShown && <DraftGlance onGlance={setGlancing} />}
          <span className={`min-w-0 flex-1 ${server.offline ? "opacity-50" : ""}`}>
            <span className="flex items-baseline gap-2">
              {renaming ? (
                <RenameField
                  ref={renameField}
                  name={bot.name}
                  label="Bot name"
                  onSave={(name) => void client.updateBot(bot.id, { name })}
                  onDone={() => setRenaming(false)}
                  className="font-medium"
                />
              ) : (
                <span className="flex min-w-0 flex-1 items-center">
                  <span className={`truncate ${bot.unread ? "font-semibold" : "font-medium"}`}>
                    {bot.name}
                  </span>
                  {/* The place of the icon opens and closes, so the name does not jump. */}
                  <span
                    role="img"
                    aria-label="Muted"
                    aria-hidden={!bot.muted}
                    className={`flex shrink-0 justify-end overflow-hidden transition-[width,opacity] duration-200 ease-out motion-reduce:transition-[opacity] ${bot.muted ? "w-4.5 opacity-100" : "w-0 opacity-0"}`}
                  >
                    <BellOffIcon className="size-3 shrink-0 text-muted-foreground" />
                  </span>
                </span>
              )}
              {bot.lastMessageAt !== null && (
                <span className="shrink-0 text-[0.6875rem] text-muted-foreground">
                  {formatRecent(bot.lastMessageAt)}
                </span>
              )}
            </span>
            <span className="flex items-center">
              {/* The status line and the draft share one place under the name and fade into each other. */}
              <span className="grid min-w-0 flex-1 text-[0.8125rem] *:col-start-1 *:row-start-1">
                <span
                  aria-hidden={showDraft}
                  className={`truncate transition-[opacity,translate,color] duration-200 ease-out ${statusTone} ${showDraft ? LINE_HIDDEN : ""}`}
                >
                  {projectName !== undefined && (
                    <span className="text-muted-foreground">{projectName} · </span>
                  )}
                  {/* Only the status pulses, so the project in front of it keeps its tone. */}
                  <span className={pulses ? "animate-pulse motion-reduce:animate-none" : ""}>
                    {bot.statusLine}
                  </span>
                </span>
                <span
                  aria-hidden={!showDraft}
                  className={`flex min-w-0 items-center gap-1.5 transition-[opacity,translate] duration-200 ease-out ${showDraft ? "" : LINE_HIDDEN}`}
                >
                  <span className="inline-flex shrink-0 items-center gap-0.5 font-medium text-draft">
                    <PencilLineIcon className="size-3" />
                    Draft
                  </span>
                  <span className="min-w-0 truncate text-muted-foreground">
                    {draft && describeDraft(draft)}
                  </span>
                </span>
              </span>
              {/* The dot marks a bot that waits for the operator or is unread, the spinner a working bot, the icon an offline bot. Their place opens and closes, so the status line does not jump. */}
              <span
                aria-hidden
                className={`grid shrink-0 items-center justify-items-end overflow-hidden transition-[width] duration-200 ease-out ${dotShown || spinnerShown || server.offline ? "w-4" : "w-0"}`}
              >
                <MonitorOffIcon
                  className={`col-start-1 row-start-1 size-3.5 shrink-0 text-muted-foreground transition-[scale,opacity] duration-200 ease-out motion-reduce:scale-100 ${
                    server.offline ? "scale-100 opacity-100" : "scale-50 opacity-0"
                  }`}
                />
                <span
                  className={`col-start-1 row-start-1 size-2 shrink-0 rounded-full bg-attention transition-[scale,opacity] duration-200 ease-out motion-reduce:scale-100 ${
                    dotShown ? "scale-100 opacity-100" : "scale-50 opacity-0"
                  }`}
                />
                {/* The turn runs on a box around the icon, so the browser does not draw the page again on every frame. A hidden spinner does not turn. */}
                <span
                  className={`col-start-1 row-start-1 inline-flex size-3 shrink-0 text-foreground transition-[scale,opacity] duration-200 ease-out motion-reduce:scale-100 ${
                    spinnerShown
                      ? "scale-100 animate-spin opacity-100 motion-reduce:animate-none"
                      : "scale-50 opacity-0"
                  }`}
                >
                  <LoaderCircleIcon className="size-full" />
                </span>
              </span>
            </span>
          </span>
        </Link>
      </BotMenu>
    </BotHoverCard>
  );
}

/**
 * Shows the card of a bot on a hover over `trigger`, which holds `children`. A drag hides it, so it
 * does not cover the list while the operator aims.
 */
function BotHoverCard({
  bot,
  trigger,
  children,
}: {
  bot: BotSummary;
  trigger: ReactElement;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const { active } = useDndContext();

  return (
    <PreviewCard.Root open={open && active === null} onOpenChange={setOpen}>
      <PreviewCard.Trigger render={trigger}>{children}</PreviewCard.Trigger>
      <PreviewCard.Portal>
        <PreviewCard.Positioner side="right" align="start" sideOffset={8} className="isolate z-50">
          <PreviewCard.Popup className={`w-56 ${HOVER_CARD}`}>
            <BotCard bot={bot} />
          </PreviewCard.Popup>
        </PreviewCard.Positioner>
      </PreviewCard.Portal>
    </PreviewCard.Root>
  );
}

/** Shows a bot's character, name, project and last message, and where it runs when it runs on another server. */
function BotCard({ bot }: { bot: BotSummary }) {
  const projects = useStore(client.projects);
  const projectName = projects.find((project) => project.id === bot.projectId)?.name ?? "Personal";
  const server = useBotServer(bot.id);

  return (
    <>
      <div className="flex min-w-0 items-center gap-1.5">
        <Character shape={bot.shape} color={bot.color} mood={moodOf(bot)} size={16} />
        <span className="truncate text-sm font-medium">{bot.name}</span>
        <span className="shrink-0 text-[0.8125rem] text-muted-foreground">{projectName}</span>
      </div>
      <p className="mt-1 line-clamp-2 text-[0.8125rem] text-muted-foreground">{bot.statusLine}</p>
      {server.shown && !server.primary && (
        <p className="mt-1 text-xs text-muted-foreground">{runsOnText(server)}</p>
      )}
    </>
  );
}

/**
 * Shows the dot or the spinner at the end of a closed line, for the bots that the line hides. The
 * caller lets the dot win, as on a bot row.
 */
function StatusMark({ dotShown, spinnerShown }: { dotShown: boolean; spinnerShown: boolean }) {
  return (
    <>
      {dotShown && <span className="ml-auto size-2 shrink-0 rounded-full bg-attention" />}
      {spinnerShown && (
        <span className="ml-auto inline-flex size-3 shrink-0 animate-spin text-foreground motion-reduce:animate-none">
          <LoaderCircleIcon className="size-full" />
        </span>
      )}
    </>
  );
}

/** Shows the clones of an orchestrating bot as one closed line, which opens into their rows. */
function CloneGroup({ clones }: { clones: ReadonlyArray<BotSummary> }) {
  const openBotId = useParams({ strict: false }).botId;
  const holdsOpenBot = clones.some((clone) => clone.id === openBotId);
  const [expanded, setExpanded] = useState(holdsOpenBot);
  const [shownBotId, setShownBotId] = useState(openBotId);

  // Opening a clone, such as from search, brings its group into view. The operator can still close it.
  if (openBotId !== shownBotId) {
    setShownBotId(openBotId);
    if (holdsOpenBot) {
      setExpanded(true);
    }
  }

  // A closed group hides the dots and spinners of its clones, so the line shows one for them. The dot wins, as on a bot row.
  const dotShown = !expanded && clones.some(needsOperator);
  const spinnerShown = !expanded && !dotShown && clones.some((clone) => clone.status === "working");

  // The line keeps 4 px from the bot row above it, and more space below the group, so it reads as part of its bot.
  return (
    <div className="pt-1 pb-2 group-last/row:pb-0">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
        className="flex w-full items-center gap-1.5 h-5 rounded-lg py-0 pr-2.5 pl-14 text-[0.8125rem] text-muted-foreground transition-colors duration-150 hover:text-foreground"
      >
        <ChevronDownIcon
          className={`size-3.5 transition-[rotate] duration-200 ease-out motion-reduce:transition-none ${expanded ? "" : "-rotate-90"}`}
        />
        {clones.length === 1 ? "1 clone" : `${clones.length} clones`}
        <StatusMark dotShown={dotShown} spinnerShown={spinnerShown} />
      </button>
      <Collapse open={expanded}>
        <div className={`${BOT_ROWS} pl-4`}>
          {clones.map((clone) => (
            <BotRow key={clone.id} bot={clone} />
          ))}
        </div>
      </Collapse>
    </div>
  );
}

/** Shows a top-level bot row with the line of its clones under it. */
function FamilyRow({ bot, clones, projectName }: Row & { projectName?: string }) {
  const openBotId = useParams({ strict: false }).botId;

  return (
    <>
      {/**
       * The connector runs from the center of the bot's character, which hides its start, to the
       * middle of the clone line, 14 px under the row. Each character ends at another height, so
       * this joins them all the same way. When the bot is open, the connector starts 4 px under its
       * selected fill instead, so it does not cross the fill.
       */}
      <div className="relative">
        <BotRow bot={bot} {...(projectName === undefined ? {} : { projectName })} />
        {clones.length > 0 && (
          <span
            aria-hidden
            className={`pointer-events-none absolute ${bot.id === openBotId ? "top-[calc(100%+4px)] h-2.5" : "top-1/2 h-[calc(50%+14px)]"} left-[27.5px] w-[24.5px] rounded-bl-lg border-b border-l border-muted-foreground`}
          />
        )}
      </div>
      {clones.length > 0 && <CloneGroup clones={clones} />}
    </>
  );
}

/** Makes a top-level row draggable. While the operator drags it, its place stays empty and shows where it lands. */
function SortableRow(row: Row) {
  const reduceMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const { setNodeRef, listeners, transform, transition, isDragging } = useSortable({
    id: row.bot.id,
    transition: reduceMotion ? null : SLIDE,
  });

  // The row keeps the link as its only focus stop, so it leaves out the drag handle attributes.
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      {...listeners}
      data-bot-drag
      className={`group/row ${isDragging ? "rounded-xl bg-sidebar-accent/50 *:opacity-0" : ""}`}
    >
      <FamilyRow {...row} />
    </div>
  );
}

/** Lists the top-level rows of one group. The clones of each orchestrator are grouped under it. */
function BotRows({ rows }: { rows: ReadonlyArray<Row> }) {
  return (
    <SortableContext items={rows.map((row) => row.bot.id)} strategy={verticalListSortingStrategy}>
      {/* An empty group hides the list, so its empty line keeps the same 4 px under the label as a row. */}
      <div className="flex flex-col gap-1 empty:hidden">
        {rows.map((row) => (
          <SortableRow key={row.bot.id} {...row} />
        ))}
      </div>
    </SortableContext>
  );
}

/**
 * Shows a pinned bot as a square in the grid. A click opens the bot, and a hover shows a card with
 * its project and last message, because the square has room for the name only.
 */
function PinnedTile({ bot }: { bot: BotSummary }) {
  const reduceMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const { setNodeRef, listeners, transform, transition, isDragging } = useSortable({
    id: bot.id,
    transition: reduceMotion ? null : SLIDE,
  });
  const server = useBotServer(bot.id);
  // The same rule as a row: the dot wins over the spinner, and an offline bot shows its icon only.
  const dotShown = needsOperator(bot) && !server.offline;
  const spinnerShown = bot.status === "working" && !dotShown && !server.offline;

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      {...listeners}
      data-bot-drag
      className={isDragging ? "rounded-xl bg-sidebar-accent/50 *:opacity-0" : ""}
    >
      <BotMenu bot={bot}>
        <BotHoverCard
          bot={bot}
          trigger={
            <Link
              to="/bots/$botId"
              params={{ botId: bot.id }}
              className={`${TILE} relative transition-colors duration-150 hover:bg-sidebar-accent ${server.offline ? "*:opacity-50" : ""}`}
              activeProps={{ className: "bg-sidebar-accent" }}
            />
          }
        >
          <Character shape={bot.shape} color={bot.color} mood={moodOf(bot)} size={CHARACTER_SIZE} />
          <span className="w-full truncate text-center text-xs">{bot.name}</span>
          <BellOffIcon
            role="img"
            aria-label="Muted"
            aria-hidden={!bot.muted}
            className={`absolute top-1.5 left-1.5 size-3 text-muted-foreground transition-[scale,opacity] duration-200 ease-out motion-reduce:scale-100 ${
              bot.muted ? "scale-100 opacity-100" : "scale-50 opacity-0"
            }`}
          />
          {/* The same dot as a row: the bot waits for the operator or has an unread reply. An offline bot shows its icon instead. The tile's `*:opacity-50` beats `opacity-0`, so the dot of an offline bot is also invisible. */}
          <span
            aria-hidden
            className={`absolute top-2 right-2 size-2 rounded-full bg-attention transition-[scale,opacity] duration-200 ease-out motion-reduce:scale-100 ${
              dotShown ? "scale-100 opacity-100" : "scale-50 opacity-0"
            } ${server.offline ? "invisible" : ""}`}
          />
          {/* The turn runs on a box around the icon, so the browser does not draw the page again on every frame. A hidden spinner does not turn. */}
          <span
            aria-hidden
            className={`absolute top-1.5 right-1.5 inline-flex size-3 text-foreground transition-[scale,opacity] duration-200 ease-out motion-reduce:scale-100 ${
              spinnerShown
                ? "scale-100 animate-spin opacity-100 motion-reduce:animate-none"
                : "scale-50 opacity-0"
            }`}
          >
            <LoaderCircleIcon className="size-full" />
          </span>
          <MonitorOffIcon
            aria-hidden
            className={`absolute top-1 right-1 size-3.5 text-muted-foreground transition-[scale,opacity] duration-200 ease-out motion-reduce:scale-100 ${
              server.offline ? "scale-100 opacity-100" : "scale-50 opacity-0"
            }`}
          />
        </BotHoverCard>
      </BotMenu>
    </div>
  );
}

/**
 * Shows the pinned bots three to a row. With nothing pinned, a drag shows a zone of one tile row
 * instead, so the operator finds where to pin, and the first pin does not move the list.
 */
function PinnedBots({ bots, firstPin }: { bots: ReadonlyArray<BotSummary>; firstPin: boolean }) {
  const { setNodeRef } = useDroppable({ id: groupDropId(PINNED) });
  const tiles = (
    <SortableContext items={bots.map((bot) => bot.id)} strategy={rectSortingStrategy}>
      {bots.map((bot) => (
        <PinnedTile key={bot.id} bot={bot} />
      ))}
    </SortableContext>
  );

  if (!firstPin) {
    return (
      <div ref={setNodeRef} className="grid grid-cols-3 gap-1">
        {tiles}
      </div>
    );
  }

  // The zone fills in once the dragged bot is over it, which puts the bot in the pinned list.
  const over = bots.length > 0;

  /**
   * The zone is a grid of the same cells, so its height is one tile. The dragged bot's hidden square
   * sits in the first cell, where it lands, so the drop ends where the bot shows after it.
   */
  return (
    <div ref={setNodeRef} className="relative grid grid-cols-3 gap-1">
      <div
        className={`absolute inset-0 flex items-center justify-center rounded-xl border border-dashed text-[0.8125rem] text-muted-foreground transition-colors duration-150 ${
          over
            ? "border-foreground/30 bg-sidebar-accent"
            : "border-foreground/20 bg-sidebar-accent/50"
        }`}
      >
        Drag here to pin
      </div>
      <div className="aspect-square" />
      <div className="invisible col-start-1 row-start-1">{tiles}</div>
    </div>
  );
}

/**
 * Makes a group draggable by its header. While the operator drags it, its place stays empty and
 * shows where it lands.
 */
function SortableGroup({
  group,
  disabled = false,
  children,
}: {
  group: string;
  disabled?: boolean;
  children: (handle: GroupHandle) => ReactNode;
}) {
  const reduceMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const { setNodeRef, setActivatorNodeRef, listeners, transform, transition, isDragging } =
    useSortable({ id: groupSortId(group), disabled, transition: reduceMotion ? null : SLIDE });

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={isDragging ? "rounded-xl bg-sidebar-accent/50 *:opacity-0" : ""}
    >
      {children({ ref: setActivatorNodeRef, listeners })}
    </div>
  );
}

/**
 * Keeps whether a bot group is open across restarts. The storage holds the closed groups, so a
 * new group starts open, unless `startsOpen` is false.
 */
function useGroupOpen(group: string, startsOpen = true) {
  const key = groupClosedKey(group);
  const [open, setOpen] = useState(() => !readPaneOpen(key, !startsOpen));

  const toggle = () => {
    setOpen(!open);
    savePaneOpen(key, open);
  };

  return [open, toggle] as const;
}

/** The header of a bot group. It opens and closes the group's list. */
function GroupToggle({
  name,
  open,
  onToggle,
  rows,
  serverLabel = null,
  locations,
}: {
  name: string;
  open: boolean;
  onToggle: () => void;
  rows: ReadonlyArray<Row>;
  /** The name of the one server of a project that this device does not have. */
  serverLabel?: string | null;
  /** The servers of a project with its directory on each, which the hover lists. Personal has none. */
  locations?: ReadonlyArray<ProjectLocation>;
}) {
  // A closed group hides the dots and spinners of its bots, so the header shows one for them. The dot wins, as on a bot row.
  const dotShown =
    !open && rows.some((row) => needsOperator(row.bot) || row.clones.some(needsOperator));
  const spinnerShown =
    !open &&
    !dotShown &&
    rows.some((row) => [row.bot, ...row.clones].some((bot) => bot.status === "working"));

  // The right padding puts the dot in the same column as the dots of the bot rows.
  const toggle = (
    <button
      type="button"
      aria-expanded={open}
      onClick={onToggle}
      className={`${GROUP_LABEL} gap-1.5 pr-4 pl-2.5 text-muted-foreground transition-colors duration-150 hover:bg-sidebar-accent`}
    >
      <ChevronDownIcon
        className={`size-3.5 shrink-0 transition-[rotate] duration-200 ease-out motion-reduce:transition-none ${open ? "" : "-rotate-90"}`}
      />
      {/* The name keeps most of the row, and the server label truncates first. */}
      <span className={serverLabel === null ? "truncate" : "max-w-[60%] shrink-0 truncate"}>
        {name}
      </span>
      {serverLabel !== null && <span className="min-w-0 truncate opacity-55">{serverLabel}</span>}
      <StatusMark dotShown={dotShown} spinnerShown={spinnerShown} />
    </button>
  );

  if (locations === undefined) {
    return toggle;
  }

  // The header fills the width of the sidebar, so the tooltip opens at the pointer, not at the middle of the row.
  return (
    <Tooltip trackCursorAxis="x">
      <TooltipTrigger render={toggle} />
      <TooltipContent>
        <p className="truncate text-sm font-medium">{name}</p>
        <ul className="mt-1 flex flex-col gap-0.5 text-[0.8125rem]">
          {locations.map((location, index) => (
            <li key={index}>
              {location.server}{" "}
              <span className="break-all text-muted-foreground">
                {location.directory ?? "No folder"}
              </span>
            </li>
          ))}
        </ul>
      </TooltipContent>
    </Tooltip>
  );
}

/** Shows one project as a header that opens and closes the list of its bots. */
function ProjectSection({
  project,
  rows,
  botCount,
  highlighted,
}: {
  project: ProjectGroup;
  rows: ReadonlyArray<Row>;
  botCount: number;
  highlighted: boolean;
}) {
  const [open, toggleOpen] = useGroupOpen(project.id);
  const [renaming, setRenaming] = useState(false);
  const serverList = useStore(servers.list);
  const projectRename = useProjectRename(project);
  const renameField = useRef<HTMLInputElement>(null);

  // While the name is in edit, a drag on the header would steal the selection in the field.
  return (
    <SortableGroup group={project.id} disabled={renaming}>
      {(handle) => (
        <BotDropZone group={project.id} highlighted={highlighted}>
          <div ref={handle.ref} {...handle.listeners}>
            <ProjectMenu
              project={project}
              botCount={botCount}
              onRename={() => setRenaming(true)}
              renameField={renameField}
            >
              {renaming ? (
                <div className={`${GROUP_LABEL} px-2.5`}>
                  <RenameField
                    ref={renameField}
                    name={project.name}
                    label="Project name"
                    onSave={projectRename.rename}
                    onDone={() => setRenaming(false)}
                  />
                </div>
              ) : (
                <GroupToggle
                  name={project.name}
                  open={open}
                  onToggle={toggleOpen}
                  rows={rows}
                  serverLabel={projectServerLabel(project, serverList)}
                  locations={projectLocations(project, serverList)}
                />
              )}
            </ProjectMenu>
          </div>

          <Collapse open={open}>
            <div className={BOT_ROWS}>
              <BotRows rows={rows} />
              {rows.length === 0 && <p className={EMPTY_HINT}>Drag bots here</p>}
            </div>
          </Collapse>
          {projectRename.dialog}
        </BotDropZone>
      )}
    </SortableGroup>
  );
}

/** Shows one section of the inbox view. Its rows do not drag, because the sections sort themselves. */
function InboxGroup({
  section,
  rows,
  projectNames,
}: {
  section: InboxSection;
  rows: ReadonlyArray<Row>;
  projectNames: ReadonlyMap<string, string>;
}) {
  // Done holds most bots and needs the operator least, so it starts closed.
  const [open, toggleOpen] = useGroupOpen(`inbox:${section}`, section !== "done");
  const openBotId = useParams({ strict: false }).botId;

  // Opening a new bot reads it, which moves it to Done. A closed section still lists the open bot, so it does not vanish.
  const parked = rows.find(
    (row) => row.bot.id === openBotId || row.clones.some((clone) => clone.id === openBotId),
  );
  const [shownParked, setShownParked] = useState(parked);
  if (parked !== undefined && parked !== shownParked) {
    setShownParked(parked);
  }

  /** Shows one row with its project in front of the status line. */
  const rowView = (row: Row) => (
    <div key={row.bot.id} className="group/row">
      <FamilyRow
        {...row}
        projectName={projectNames.get(row.bot.projectId ?? PERSONAL) ?? "Personal"}
      />
    </div>
  );

  return (
    <section>
      <GroupToggle
        name={INBOX_SECTION_NAMES[section]}
        open={open}
        onToggle={toggleOpen}
        rows={rows}
      />
      <Collapse open={open}>
        <div className={BOT_ROWS}>{rows.map(rowView)}</div>
      </Collapse>
      {/* The last parked row stays while it collapses, so it does not vanish at once. */}
      <Collapse open={!open && parked !== undefined}>
        <div className={BOT_ROWS}>{shownParked !== undefined && rowView(shownParked)}</div>
      </Collapse>
    </section>
  );
}

/** Removes the cached threads of bots that no longer exist. A new bot list mounts it again by its `key`. */
function ThreadCacheCleanup({ botIds }: { botIds: string }) {
  useMountEffect(() => forgetDeletedThreads(botIds.split(",") as Array<BotId>));

  return null;
}

export function BotList() {
  const bots = useStore(client.bots);
  const openBotId = useParams({ strict: false }).botId;
  const [creating, setCreating] = useState<"bot" | "project" | null>(null);
  const [newOpen, setNewOpen] = useState(false);
  const [newBotName, setNewBotName] = useState("");
  /** Closes the create dialog when it reports that it closed. */
  const closeCreate = (open: boolean) => open || setCreating(null);
  const projects = useStore(client.projects);
  const personalIndex = useStore(client.personalIndex);
  const connection = useStore(client.connection);
  const updates = useUpdates();
  const [search, setSearch] = useState<{ open: boolean; instant: boolean }>({
    open: false,
    instant: false,
  });
  // Each dialog mounts on first open and stays mounted after, so closing transitions keep working.
  const [searchLoaded, setSearchLoaded] = useState(false);
  if (search.open && !searchLoaded) {
    setSearchLoaded(true);
  }

  const [newLoaded, setNewLoaded] = useState(false);
  if (newOpen && !newLoaded) {
    setNewLoaded(true);
  }

  const [newBotLoaded, setNewBotLoaded] = useState(false);
  if (creating === "bot" && !newBotLoaded) {
    setNewBotLoaded(true);
  }

  const [newProjectLoaded, setNewProjectLoaded] = useState(false);
  if (creating === "project" && !newProjectLoaded) {
    setNewProjectLoaded(true);
  }

  const [accountOpen, setAccountOpen] = useState(false);
  const [personalOpen, togglePersonal] = useGroupOpen(PERSONAL);
  const reduceMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const wide = useMediaQuery(WIDE_WINDOW);
  const botsById = new Map(bots.map((bot) => [bot.id, bot]));
  const botIds = bots.map((bot) => bot.id).join();
  const storeGroups = groupBots(bots, projects);
  const drag = useBotDrag(storeGroups, botsById);
  const draggedBot = drag.draggedBotId === undefined ? undefined : botsById.get(drag.draggedBotId);
  const [dragShapeOfBot, setDragShapeOfBot] = useState<DragShape | null>(null);

  const storeOrder = groupOrder(projects, personalIndex);
  const groupDrag = useGroupDrag(storeOrder);
  const projectsById = new Map(projects.map((project) => [project.id, project]));
  const serverList = useStore(servers.list);
  const inboxShown = useStore(sidebarView) === "inbox";
  const [shownView, setShownView] = useState(inboxShown);
  const [viewSwitched, setViewSwitched] = useState(false);

  // The list fades only on a switch, not when the sidebar first shows.
  if (shownView !== inboxShown) {
    setShownView(inboxShown);
    setViewSwitched(true);
  }

  // An offline bot shows no dot on its row, so it does not call from the button either.
  const someoneNeedsYou = bots.some((bot) => {
    const server = serverList.find((each) => each.key === servers.serverOfBot(bot.id)?.key);

    return needsOperator(bot) && (server === undefined || server.live);
  });
  const inboxDotShown = someoneNeedsYou && !inboxShown;
  const inboxRows = Object.entries(storeGroups)
    .filter(([group]) => group !== PINNED)
    .flatMap(([, botIdsOfGroup]) => botRows(bots, botIdsOfGroup));
  const projectNames = new Map(projects.map((project) => [project.id, project.name]));

  // One drag context holds both drags, so a group header and a bot row each start their own.
  const dragContext = {
    sensors: drag.context.sensors,
    collisionDetection: ((args) =>
      isGroupSortId(args.active.id)
        ? groupDrag.collisionDetection(args)
        : drag.context.collisionDetection(args)) satisfies CollisionDetection,
    onDragStart: (event: DragStartEvent) => {
      if (isGroupSortId(event.active.id)) {
        return groupDrag.onDragStart(event);
      }

      setDragShapeOfBot(
        dragShape(event, storeGroups[PINNED]?.includes(event.active.id as BotId) ?? false),
      );
      drag.context.onDragStart(event);
    },
    // Only a bot moves between groups while it is dragged. A group moves on the drop.
    onDragOver: (event: DragOverEvent) => {
      if (!isGroupSortId(event.active.id)) {
        drag.context.onDragOver(event);
      }
    },
    onDragEnd: (event: DragEndEvent) =>
      isGroupSortId(event.active.id) ? groupDrag.onDragEnd(event) : drag.context.onDragEnd(event),
    onDragCancel: () => {
      groupDrag.onDragCancel();
      drag.context.onDragCancel();
    },
  };

  /** Lists the rows of a group in the order that the store or the running drag gives. */
  const rowsOf = (group: string) => botRows(bots, drag.groups[group] ?? []);

  const personal = rowsOf(PERSONAL);
  const pinned = rowsOf(PINNED).map((row) => row.bot);
  // Without pinned bots, a dragged bot shows where it can pin.
  const firstPin = draggedBot !== undefined && storeGroups[PINNED]?.length === 0;
  const mirrorIsTile = draggedBot !== undefined && pinned.includes(draggedBot);

  const searchCommands: SearchCommands = {
    newBot: (name = "") => {
      setNewBotName(name);
      setCreating("bot");
    },
    newProject: () => setCreating("project"),
    checkForUpdates: () => void updates.checkNow(),
    openAccount: () => setAccountOpen(true),
  };

  // A shortcut opens the search without motion. The button opens it with motion.
  useSearchShortcuts({
    onToggle: () => setSearch((current) => ({ open: !current.open, instant: true })),
    onNew: () => setNewOpen(true),
    onBotOpened: () => setSearch((current) => ({ ...current, open: false })),
  });

  return (
    <nav className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
      {/* Bots also go away by their own hand or on another device. An empty list may not have arrived yet, so it forgets nothing. */}
      {botIds !== "" && <ThreadCacheCleanup key={botIds} botIds={botIds} />}
      <header className="window-drag window-buttons-inset flex h-13 shrink-0 items-center justify-end gap-1.5 px-3">
        <Button
          variant="secondary"
          size="icon"
          aria-label="Inbox"
          aria-pressed={inboxShown}
          className={`relative rounded-full ${inboxShown ? "bg-bubble-sent text-bubble-sent-foreground hover:bg-bubble-sent/80" : ""}`}
          onClick={() => setSidebarView(inboxShown ? "projects" : "inbox")}
        >
          <InboxIcon />
          <span
            aria-hidden
            className={`absolute top-0 right-0 size-2 rounded-full bg-attention ring-2 ring-sidebar transition-[scale,opacity] duration-200 ease-out motion-reduce:scale-100 ${
              inboxDotShown ? "scale-100 opacity-100" : "scale-50 opacity-0"
            }`}
          />
        </Button>
        <Button
          variant="secondary"
          size="icon"
          aria-label="Search"
          className="rounded-full"
          onClick={() => setSearch({ open: true, instant: false })}
        >
          <SearchIcon />
        </Button>
        {searchLoaded && (
          <Suspense fallback={null}>
            <SearchDialog
              open={search.open}
              onOpenChange={(open) => setSearch((current) => ({ ...current, open }))}
              instant={search.instant}
              commands={searchCommands}
            />
          </Suspense>
        )}

        <Button
          variant="secondary"
          size="icon"
          aria-label="New"
          className="rounded-full"
          onClick={() => setNewOpen(true)}
        >
          <PlusIcon />
        </Button>
        {newLoaded && (
          <Suspense fallback={null}>
            <NewDialog open={newOpen} onOpenChange={setNewOpen} commands={searchCommands} />
          </Suspense>
        )}

        {/* A new bot joins the project of the bot that is open, unless the operator picks another. */}
        {newBotLoaded && (
          <Suspense fallback={null}>
            <NewBotDialog
              open={creating === "bot"}
              onOpenChange={closeCreate}
              projectId={bots.find((bot) => bot.id === openBotId)?.projectId ?? null}
              name={newBotName}
            />
          </Suspense>
        )}
        {newProjectLoaded && (
          <Suspense fallback={null}>
            <NewProjectDialog open={creating === "project"} onOpenChange={closeCreate} />
          </Suspense>
        )}
      </header>

      <DndContext {...dragContext} measuring={MEASURING}>
        <ScrollArea className="min-h-0 flex-1">
          <div className="flex flex-col gap-3 px-3 pb-3">
            {/* The grid brings its own gap, so the list has no empty gap at the top while it is closed. */}
            <div className="-mb-3">
              <Collapse open={pinned.length > 0 || firstPin}>
                <div className="pb-3">
                  <PinnedBots bots={pinned} firstPin={firstPin} />
                </div>
              </Collapse>
            </div>

            {inboxShown && (
              <div key="inbox" className={`flex flex-col gap-3 ${viewSwitched ? VIEW_FADE : ""}`}>
                {inboxSections(inboxRows).map((section) => (
                  <InboxGroup
                    key={section.id}
                    section={section.id}
                    rows={section.rows}
                    projectNames={projectNames}
                  />
                ))}
              </div>
            )}

            {!inboxShown && (
              <div
                key="projects"
                className={`flex flex-col gap-3 ${viewSwitched ? VIEW_FADE : ""}`}
              >
                <SortableContext
                  items={groupDrag.order.map(groupSortId)}
                  strategy={verticalListSortingStrategy}
                >
                  {groupDrag.order.map((group) => {
                    const project = projectsById.get(group);

                    if (project !== undefined) {
                      return (
                        <ProjectSection
                          key={project.id}
                          project={project}
                          rows={rowsOf(project.id)}
                          botCount={bots.filter((bot) => bot.projectId === project.id).length}
                          highlighted={drag.highlightedGroup === project.id}
                        />
                      );
                    }

                    return (
                      <SortableGroup key={PERSONAL} group={PERSONAL}>
                        {(handle) => (
                          <BotDropZone
                            group={PERSONAL}
                            highlighted={drag.highlightedGroup === PERSONAL}
                          >
                            {/* Without a project there is one plain list, so the heading would only add noise. */}
                            {projects.length > 0 && (
                              <div ref={handle.ref} {...handle.listeners}>
                                <GroupToggle
                                  name="Personal"
                                  open={personalOpen}
                                  onToggle={togglePersonal}
                                  rows={personal}
                                />
                              </div>
                            )}
                            <Collapse open={personalOpen || projects.length === 0}>
                              <div className={BOT_ROWS}>
                                <BotRows rows={personal} />
                                {projects.length > 0 && personal.length === 0 && (
                                  <p className={EMPTY_HINT}>Drag bots here</p>
                                )}
                              </div>
                            </Collapse>
                          </BotDropZone>
                        )}
                      </SortableGroup>
                    );
                  })}
                </SortableContext>
              </div>
            )}

            {/* A wide window shows the empty state in the main area. On a phone the list is the home page, so it shows it here. */}
            {bots.length === 0 && !wide && (
              <div className="pt-24">
                <Suspense fallback={null}>
                  <NoBots />
                </Suspense>
              </div>
            )}
          </div>
        </ScrollArea>

        {/* The copy under the pointer. Its rows do not animate, so it shows at once and stays still. */}
        <DragOverlay dropAnimation={reduceMotion ? null : { ...defaultDropAnimation, ...SLIDE }}>
          {draggedBot !== undefined && dragShapeOfBot !== null && (
            <DragMirror bot={draggedBot} tile={mirrorIsTile} shape={dragShapeOfBot}>
              <BotRow bot={draggedBot} />
            </DragMirror>
          )}
          {/* A dragged group shows only its header, also when its bots are open. */}
          {groupDrag.draggedGroup !== null && (
            <div className="rounded-lg bg-sidebar-accent px-1.5 shadow-lg ring-1 ring-foreground/10 **:transition-none">
              <GroupToggle
                name={projectsById.get(groupDrag.draggedGroup)?.name ?? "Personal"}
                open={!readPaneOpen(groupClosedKey(groupDrag.draggedGroup))}
                onToggle={() => undefined}
                rows={rowsOf(groupDrag.draggedGroup)}
              />
            </div>
          )}
        </DragOverlay>
      </DndContext>

      <footer className="flex items-center gap-2 px-3 pt-1.5 pb-3">
        {/* A restart that this client asked for drops the connection by design. The update pill tells that story. */}
        <AccountMenu
          connected={connection === "connected"}
          connecting={connection !== "connected" && !updates.restarting}
          open={accountOpen}
          onOpenChange={setAccountOpen}
        />
        <UpdatePill updates={updates} />
      </footer>
    </nav>
  );
}
