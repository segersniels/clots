import { PreviewCard } from "@base-ui/react/preview-card";
import { Character } from "@clots/character";
import {
  botRows,
  describeDraft,
  formatRecent,
  groupBots,
  groupOrder,
  groupServersLabel,
  hasContent,
  moodOf,
  needsOperator,
  PERSONAL,
  PINNED,
  type BotGroups as Groups,
  type BotRow as Row,
  type GroupServersLabel,
  type ProjectGroup,
} from "@clots/client-runtime";
import type { BotId, BotSummary } from "@clots/contracts";
import {
  defaultDropAnimation,
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  useDndContext,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
  type DraggableSyntheticListeners,
  type UniqueIdentifier,
} from "@dnd-kit/core";
import {
  arrayMove,
  rectSortingStrategy,
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Link, useParams } from "@tanstack/react-router";
import {
  ChevronDownIcon,
  LoaderCircleIcon,
  MonitorOffIcon,
  PencilLineIcon,
  PlusIcon,
  SearchIcon,
  ServerIcon,
} from "lucide-react";
import { useRef, useState, type ReactNode, type RefObject } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useMediaQuery } from "@/hooks/use-media-query";
import { runsOnText, useBotServer } from "@/hooks/use-bot-server";
import { useMountEffect } from "@/hooks/use-mount-effect";
import { readPaneOpen, savePaneOpen } from "@/lib/pane-width";

import { client, servers, useStore } from "../client.ts";
import { useDraft } from "../drafts.ts";
import { forgetDeletedThreads } from "../thread-cache.ts";
import { BotMenu } from "./BotMenu.tsx";
import { Collapse } from "./Collapse.tsx";
import { NewBotDialog, NewProjectDialog, NoBots } from "./CreateDialog.tsx";
import { AccountMenu } from "./AccountMenu.tsx";
import { UpdatePill, useUpdates } from "./UpdateControl.tsx";
import { ProjectMenu, useProjectRename } from "./ProjectMenu.tsx";
import {
  NewDialog,
  SearchDialog,
  useSearchShortcuts,
  type SearchCommands,
} from "./SearchDialog.tsx";

/** The line of an empty group. It sits on the label line, like the empty lines of the details pane. */
const EMPTY_HINT = "px-1 text-sm text-muted-foreground";

/** The card that shows on hover over a bot, in the style of the pinned bots' card. */
const HOVER_CARD =
  "origin-(--transform-origin) rounded-xl bg-popover px-3 py-2.5 text-popover-foreground shadow-md ring-1 ring-foreground/10 transition-[opacity,scale] duration-200 ease-out data-starting-style:scale-95 data-starting-style:opacity-0 data-ending-style:scale-95 data-ending-style:opacity-0 motion-reduce:data-starting-style:scale-100 motion-reduce:data-ending-style:scale-100";

/**
 * The label row of a group: 28 px high, with its text on the label line. The hover background reaches
 * past the line, so its padding moves into a negative margin.
 */
const GROUP_LABEL =
  "-mx-1.5 flex h-7 w-[calc(100%+0.75rem)] items-center rounded-lg text-[0.8125rem]";

/** The window width from which the sidebar shows beside the main area. It matches the Tailwind `md` breakpoint. */
const WIDE_WINDOW = "(min-width: 48rem)";

/** Keeps the bot rows apart from each other and from the heading above them. */
const BOT_ROWS = "flex flex-col gap-1 pt-1";

/** A pinned bot's square. The dragged copy takes the same layout over the grid. */
const TILE = "flex aspect-square flex-col items-center justify-center gap-1 rounded-xl px-1";

/** The height of a bot row: 8 px above and below its 36 px character. */
const ROW_HEIGHT = 52;

/** The size of the character in a row and in a tile. */
const CHARACTER_SIZE = 36;

/** The top left of the character in a row. */
const ROW_CHARACTER = { x: 10, y: 8 };

/** The height of a tile's content: the character, a 4 px gap and the 16 px name line. */
const TILE_CONTENT_HEIGHT = 56;

/** Slides the rows out of the way of a dragged bot, and the dragged copy into its place on the drop. */
const SLIDE = { duration: 250, easing: "cubic-bezier(0.23, 1, 0.32, 1)" };

/**
 * Measures the rows again during a drag, at most each 100 ms. The list moves under the pointer when
 * the pin zone opens or a bot changes its group, and the first measurement does not show that.
 */
const MEASURING = { droppable: { frequency: 100 } };

/** Gives the drop area of a group an id that cannot be the id of a bot. */
const groupDropId = (group: string) => `group:${group}`;

/** Gives a group, which the operator drags by its header, an id that cannot be the id of a bot or a drop area. */
const groupSortId = (group: string) => `section:${group}`;

/** Checks whether an id belongs to a dragged group and not to a bot. */
const isGroupSortId = (id: UniqueIdentifier) => String(id).startsWith("section:");

/**
 * Aims at the tile or drop area under the pointer, or at the nearest one. The dragged copy changes
 * its shape between a row and a tile, so the place of the copy does not tell where the operator aims.
 */
const nearestToPointer: CollisionDetection = ({
  pointerCoordinates,
  droppableContainers,
  droppableRects,
}) => {
  if (pointerCoordinates === null) {
    return [];
  }

  const { x, y } = pointerCoordinates;

  return droppableContainers
    .flatMap((droppableContainer) => {
      const rect = droppableRects.get(droppableContainer.id);
      if (rect === undefined) {
        return [];
      }

      // The distance is 0 while the pointer is inside the rectangle.
      const value = Math.hypot(
        Math.max(rect.left - x, 0, x - rect.right),
        Math.max(rect.top - y, 0, y - rect.bottom),
      );

      return [{ id: droppableContainer.id, data: { droppableContainer, value } }];
    })
    .sort((first, second) => first.data.value - second.data.value);
};

/**
 * Aims at the place in a list from top to bottom where the pointer is. The dragged item goes below
 * each item whose middle is above the pointer. The items have different heights, such as a bot with
 * open clones, so the nearest middle is often an item far from the pointer. Returns nothing when the
 * place is after the last item of a list that the dragged item is not in.
 */
const placeInList: CollisionDetection = ({
  active,
  pointerCoordinates,
  droppableContainers,
  droppableRects,
}) => {
  if (pointerCoordinates === null) {
    return [];
  }

  const items = droppableContainers
    .flatMap((container) => {
      const rect = droppableRects.get(container.id);

      return rect === undefined ? [] : [{ id: container.id, rect }];
    })
    .sort((first, second) => first.rect.top - second.rect.top);
  const itemsAbove = items.filter(
    ({ id, rect }) => id !== active.id && rect.top + rect.height / 2 < pointerCoordinates.y,
  );
  const target = items[itemsAbove.length];

  return target === undefined ? [] : [{ id: target.id }];
};

/** The header of a group starts its drag. */
interface GroupHandle {
  readonly ref: (element: HTMLElement | null) => void;
  readonly listeners: DraggableSyntheticListeners;
}

/** Finds the group of a bot row, or of the drop area of a group. */
function groupOf(groups: Groups, id: UniqueIdentifier) {
  const name = String(id);
  if (name.startsWith("group:")) {
    return name.slice("group:".length);
  }

  return Object.keys(groups).find((group) => groups[group]?.includes(name as BotId));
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

function BotRow({ bot }: { bot: BotSummary }) {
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
  let statusTone = "text-muted-foreground";
  if (bot.status === "working" && !showDraft) {
    statusTone = "animate-pulse motion-reduce:animate-none";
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
    <BotHoverCard bot={bot}>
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
            size={36}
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
                <span
                  className={`min-w-0 flex-1 truncate ${bot.unread ? "font-semibold" : "font-medium"}`}
                >
                  {bot.name}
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
                  {bot.statusLine}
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

/** Shows the card of a bot on hover, as a pinned tile does. A drag hides it, so it does not cover the list while the operator aims. */
function BotHoverCard({ bot, children }: { bot: BotSummary; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const { active } = useDndContext();

  return (
    <PreviewCard.Root open={open && active === null} onOpenChange={setOpen}>
      <PreviewCard.Trigger render={<div />}>{children}</PreviewCard.Trigger>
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
        {dotShown && <span className="ml-auto size-2 shrink-0 rounded-full bg-attention" />}
        {spinnerShown && (
          <span className="ml-auto inline-flex size-3 shrink-0 animate-spin text-foreground motion-reduce:animate-none">
            <LoaderCircleIcon className="size-full" />
          </span>
        )}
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

/** Makes a top-level row draggable. While the operator drags it, its place stays empty and shows where it lands. */
function SortableRow({ bot, clones }: Row) {
  const openBotId = useParams({ strict: false }).botId;
  const reduceMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const { setNodeRef, listeners, transform, transition, isDragging } = useSortable({
    id: bot.id,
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
      {/**
       * The connector runs from the center of the bot's character, which hides its start, to the
       * middle of the clone line, 14 px under the row. Each character ends at another height, so
       * this joins them all the same way. When the bot is open, the connector starts 4 px under its
       * selected fill instead, so it does not cross the fill.
       */}
      <div className="relative">
        <BotRow bot={bot} />
        {clones.length > 0 && (
          <span
            aria-hidden
            className={`pointer-events-none absolute ${bot.id === openBotId ? "top-[calc(100%+4px)] h-2.5" : "top-1/2 h-[calc(50%+14px)]"} left-[27.5px] w-[24.5px] rounded-bl-lg border-b border-l border-muted-foreground`}
          />
        )}
      </div>
      {clones.length > 0 && <CloneGroup clones={clones} />}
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
  const [cardOpen, setCardOpen] = useState(false);
  const { setNodeRef, listeners, transform, transition, isDragging, active } = useSortable({
    id: bot.id,
    transition: reduceMotion ? null : SLIDE,
  });
  const server = useBotServer(bot.id);

  // A drag hides the card, so it does not cover the grid while the operator aims.
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      {...listeners}
      data-bot-drag
      className={isDragging ? "rounded-xl bg-sidebar-accent/50 *:opacity-0" : ""}
    >
      <BotMenu bot={bot}>
        <PreviewCard.Root open={cardOpen && active === null} onOpenChange={setCardOpen}>
          <PreviewCard.Trigger
            render={
              <Link
                to="/bots/$botId"
                params={{ botId: bot.id }}
                className={`${TILE} relative transition-colors duration-150 hover:bg-sidebar-accent ${server.offline ? "*:opacity-50" : ""}`}
                activeProps={{ className: "bg-sidebar-accent" }}
              />
            }
          >
            <Character shape={bot.shape} color={bot.color} mood={moodOf(bot)} size={36} />
            <span className="w-full truncate text-center text-xs">{bot.name}</span>
            {/* The same dot as a row: the bot waits for the operator or has an unread reply. An offline bot shows its icon instead. The tile's `*:opacity-50` beats `opacity-0`, so the dot of an offline bot is also invisible. */}
            <span
              aria-hidden
              className={`absolute top-2 right-2 size-2 rounded-full bg-attention transition-[scale,opacity] duration-200 ease-out motion-reduce:scale-100 ${
                needsOperator(bot) && !server.offline
                  ? "scale-100 opacity-100"
                  : "scale-50 opacity-0"
              } ${server.offline ? "invisible" : ""}`}
            />
            <MonitorOffIcon
              aria-hidden
              className={`absolute top-1 right-1 size-3.5 text-muted-foreground transition-[scale,opacity] duration-200 ease-out motion-reduce:scale-100 ${
                server.offline ? "scale-100 opacity-100" : "scale-50 opacity-0"
              }`}
            />
          </PreviewCard.Trigger>
          <PreviewCard.Portal>
            <PreviewCard.Positioner
              side="right"
              align="start"
              sideOffset={8}
              className="isolate z-50"
            >
              <PreviewCard.Popup className={`w-56 ${HOVER_CARD}`}>
                <BotCard bot={bot} />
              </PreviewCard.Popup>
            </PreviewCard.Positioner>
          </PreviewCard.Portal>
        </PreviewCard.Root>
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

/** The sizes and the grab point of a dragged bot, which the dragged copy needs to change between a row and a tile. */
interface DragShape {
  /** The drag started on a pinned tile, not on a row. */
  readonly fromTile: boolean;
  readonly rowWidth: number;
  readonly tileSize: number;
  /** Where the pointer took the bot, from the top left of the row or tile. */
  readonly grab: { readonly x: number; readonly y: number };
}

/**
 * Measures the shape of a drag from the row or tile that it started on. Rows span the list, and three
 * tiles fill it with two 4 px gaps. dnd-kit measures the dragged element only after the drag starts,
 * so this measures the element that the pointer pressed.
 */
function dragShape({ activatorEvent }: DragStartEvent, fromTile: boolean): DragShape {
  const pressed = activatorEvent?.target instanceof Element ? activatorEvent.target : null;
  const rect = pressed?.closest("[data-bot-drag]")?.getBoundingClientRect();
  const width = rect?.width ?? 0;
  const point =
    activatorEvent !== null && "touches" in activatorEvent
      ? (activatorEvent as TouchEvent).touches[0]
      : (activatorEvent as MouseEvent | null);

  return {
    fromTile,
    rowWidth: fromTile ? width * 3 + 8 : width,
    tileSize: fromTile ? width : (width - 8) / 3,
    grab: {
      x: (point?.clientX ?? 0) - (rect?.left ?? 0),
      y: (point?.clientY ?? 0) - (rect?.top ?? 0),
    },
  };
}

/**
 * Shows the dragged bot as a row over the list and as a tile over the pinned grid, so the operator
 * sees how it will look where it lands. The character stays under the pointer while the shape
 * changes. The time and the status line fade out, and the name fades in under the character.
 */
function DragMirror({ bot, tile, shape }: { bot: BotSummary; tile: boolean; shape: DragShape }) {
  const { fromTile, rowWidth, tileSize, grab } = shape;
  const tileCharacter = {
    x: (tileSize - CHARACTER_SIZE) / 2,
    y: (tileSize - TILE_CONTENT_HEIGHT) / 2,
  };
  const half = CHARACTER_SIZE / 2;

  // The shape that the drag started in stays where it was taken. The other one centers its character on the pointer.
  const rowAt = fromTile
    ? { x: grab.x - ROW_CHARACTER.x - half, y: grab.y - ROW_CHARACTER.y - half }
    : { x: 0, y: 0 };
  const tileAt = fromTile
    ? { x: 0, y: 0 }
    : { x: grab.x - tileCharacter.x - half, y: grab.y - tileCharacter.y - half };
  const at = tile ? tileAt : rowAt;
  const character = tile ? tileCharacter : ROW_CHARACTER;

  return (
    <div
      style={{
        width: tile ? tileSize : rowWidth,
        height: tile ? tileSize : ROW_HEIGHT,
        transform: `translate(${at.x}px, ${at.y}px)`,
      }}
      className="relative overflow-hidden rounded-xl bg-sidebar-accent shadow-lg ring-1 ring-foreground/10 transition-[width,height,transform] duration-250 ease-out motion-reduce:transition-none"
    >
      {/* The row keeps its width while the copy narrows, so its text fades out instead of wrapping. Its own character stays hidden. */}
      <div
        style={{ width: rowWidth }}
        className={`absolute top-0 left-0 transition-opacity duration-150 ease-out motion-reduce:transition-none **:transition-none [&_a>:first-child]:invisible ${tile ? "opacity-0" : ""}`}
      >
        <BotRow bot={bot} />
      </div>
      <span
        style={{ transform: `translate(${character.x}px, ${character.y}px)` }}
        className="absolute top-0 left-0 flex transition-transform duration-250 ease-out motion-reduce:transition-none"
      >
        <Character shape={bot.shape} color={bot.color} mood={moodOf(bot)} size={CHARACTER_SIZE} />
      </span>
      <span
        style={{ top: tileCharacter.y + CHARACTER_SIZE + 4, width: tileSize }}
        className={`absolute left-0 truncate px-1 text-center text-xs transition-opacity duration-250 ease-out motion-reduce:transition-none ${tile ? "" : "opacity-0"}`}
      >
        {bot.name}
      </span>
    </div>
  );
}

/**
 * Lets the operator drag a bot to another place in its group, or into another group. During the drag,
 * and until the store shows the new order, the list shows the dragged order instead of the store order.
 */
function useBotDrag(storeGroups: Groups, botsById: ReadonlyMap<BotId, BotSummary>) {
  const [dragged, setDragged] = useState<{ botId: BotId; from: string } | null>(null);
  const [override, setOverride] = useState<Groups | null>(null);

  // The server saved the drop, so the store order is the same as the dragged order now.
  if (
    dragged === null &&
    override !== null &&
    JSON.stringify(override) === JSON.stringify(storeGroups)
  ) {
    setOverride(null);
  }

  const groups = override ?? storeGroups;

  const sensors = useSensors(
    // A drag starts after a short move, so a click still opens the bot.
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    // On a touch screen a swipe scrolls the list, and a press and hold starts a drag.
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 5 } }),
  );

  /** Aims inside the group under the pointer, or the nearest one, so a bot can only land in that group. */
  const collisionDetection: CollisionDetection = (args) => {
    const zones = args.droppableContainers.filter((container) =>
      String(container.id).startsWith("group:"),
    );
    const zone = nearestToPointer({ ...args, droppableContainers: zones })[0];
    if (zone === undefined) {
      return [];
    }

    const group = groupOf(groups, zone.id);

    // A clone stays in the project of its bot, so the other projects do not take it.
    const bot = botsById.get(args.active.id as BotId);
    if (
      bot !== undefined &&
      bot.clonedFrom !== null &&
      group !== PINNED &&
      group !== (bot.projectId ?? PERSONAL)
    ) {
      return [];
    }

    const rows = args.droppableContainers.filter(
      (container) => group !== undefined && groups[group]?.includes(container.id as BotId),
    );

    // The pinned bots are a grid, so the bot takes the place of the tile under the pointer.
    if (group === PINNED && rows.length > 0) {
      return nearestToPointer({ ...args, droppableContainers: rows });
    }

    const place = placeInList({ ...args, droppableContainers: rows });

    // A bot from another group lands after the last row, or as the only row of an empty group.
    return place.length > 0 ? place : [zone];
  };

  const onDragStart = ({ active }: DragStartEvent) => {
    const from = groupOf(groups, active.id);
    if (from === undefined) {
      return;
    }

    setDragged({ botId: active.id as BotId, from });
    setOverride(groups);
  };

  /** Moves the dragged bot into the group under the pointer. Inside a group, the sortable list moves it. */
  const onDragOver = ({ active, over }: DragOverEvent) => {
    if (over === null) {
      return;
    }

    const from = groupOf(groups, active.id);
    const to = groupOf(groups, over.id);
    if (from === undefined || to === undefined || from === to) {
      return;
    }

    // A bot moves only into a project on its own server.
    if (to !== PINNED && to !== PERSONAL && !client.canMoveTo(active.id as BotId, to)) {
      return;
    }

    const target = [...(groups[to] ?? [])];
    const overIndex = target.indexOf(over.id as BotId);
    target.splice(overIndex === -1 ? target.length : overIndex, 0, active.id as BotId);

    setOverride({
      ...groups,
      [from]: (groups[from] ?? []).filter((botId) => botId !== active.id),
      [to]: target,
    });
  };

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    setDragged(null);

    const group = groupOf(groups, active.id);
    if (dragged === null || group === undefined) {
      return setOverride(null);
    }

    const rows = groups[group] ?? [];
    const overIndex = over === null ? -1 : rows.indexOf(over.id as BotId);
    const order =
      overIndex === -1 ? rows : arrayMove([...rows], rows.indexOf(active.id as BotId), overIndex);
    const dropped = { ...groups, [group]: order };
    setOverride(dropped);

    const joins = group !== dragged.from;
    if (!joins && order.join() === storeGroups[group]?.join()) {
      return;
    }

    const botId = dragged.botId;
    void (async () => {
      // A bot from another group joins this one first, then takes its place. A pinned bot keeps its project.
      if (joins && group === PINNED) {
        await client.setBotPinned(botId, true);
      } else if (joins) {
        // A clone only leaves the pinned bots here, for the project that it is in already.
        if (botsById.get(botId)?.clonedFrom === null) {
          await client.setBotProject(botId, group === PERSONAL ? null : group);
        }

        if (dragged.from === PINNED) {
          await client.setBotPinned(botId, false);
        }
      }

      await client.reorderBots(order);
    })().finally(() => {
      // A failed call, or a bot that came or went meanwhile, must not hold the dragged order forever.
      setTimeout(() => setOverride((current) => (current === dropped ? null : current)), 2000);
    });
  };

  const onDragCancel = () => {
    setDragged(null);
    setOverride(null);
  };

  const joinedGroup = dragged === null ? undefined : groupOf(groups, dragged.botId);

  return {
    groups,
    draggedBotId: dragged?.botId,
    // The group lights up when the dragged bot joins it from another group.
    highlightedGroup: dragged !== null && joinedGroup !== dragged.from ? joinedGroup : undefined,
    context: { sensors, collisionDetection, onDragStart, onDragOver, onDragEnd, onDragCancel },
  };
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
 * Lets the operator drag a group by its header to another place in the sidebar. Until the store
 * shows the new order, the list shows the dropped order instead of the store order.
 */
function useGroupDrag(storeOrder: ReadonlyArray<string>) {
  const [draggedGroup, setDraggedGroup] = useState<string | null>(null);
  const [override, setOverride] = useState<ReadonlyArray<string> | null>(null);

  // The server saved the drop, so the store order is the same as the dropped order now.
  if (draggedGroup === null && override !== null && override.join() === storeOrder.join()) {
    setOverride(null);
  }

  const order = override ?? storeOrder;

  /** Aims at the groups only, so a group never lands between the bots of another group. */
  const collisionDetection: CollisionDetection = (args) =>
    placeInList({
      ...args,
      droppableContainers: args.droppableContainers.filter((container) =>
        isGroupSortId(container.id),
      ),
    });

  const onDragStart = ({ active }: DragStartEvent) =>
    setDraggedGroup(String(active.id).slice("section:".length));

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    setDraggedGroup(null);
    if (over === null) {
      return;
    }

    const from = order.indexOf(String(active.id).slice("section:".length));
    const to = order.indexOf(String(over.id).slice("section:".length));
    if (from === -1 || to === -1 || from === to) {
      return;
    }

    const dropped = arrayMove([...order], from, to);
    setOverride(dropped);

    const projectIds = dropped.filter((group) => group !== PERSONAL);
    void client.reorderProjects(projectIds, dropped.indexOf(PERSONAL)).finally(() => {
      // A failed call, or a project that came or went meanwhile, must not hold the dropped order forever.
      setTimeout(() => setOverride((current) => (current === dropped ? null : current)), 2000);
    });
  };

  return {
    order,
    draggedGroup,
    collisionDetection,
    onDragStart,
    onDragEnd,
    onDragCancel: () => setDraggedGroup(null),
  };
}

/** Names the storage key that marks a group as closed. */
const groupClosedKey = (group: string) => `clots.groupClosed.${group}`;

/**
 * Keeps whether a bot group is open across restarts. The storage holds the closed groups, so a
 * new group starts open.
 */
function useGroupOpen(group: string) {
  const key = groupClosedKey(group);
  const [open, setOpen] = useState(() => !readPaneOpen(key));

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
  title,
  servers,
  labeled = false,
}: {
  name: string;
  open: boolean;
  onToggle: () => void;
  rows: ReadonlyArray<Row>;
  title?: string;
  /** Marks a group that more than one server holds, or names the servers of a group that this device does not have. */
  servers?: ReactNode;
  /** A label with server names follows the name. The name keeps most of the row, and the label truncates first. */
  labeled?: boolean;
}) {
  // A closed group hides the dots of its bots, so the header shows one for them.
  const dotShown =
    !open && rows.some((row) => needsOperator(row.bot) || row.clones.some(needsOperator));

  // The right padding puts the dot in the same column as the dots of the bot rows.
  return (
    <button
      type="button"
      aria-expanded={open}
      onClick={onToggle}
      className={`${GROUP_LABEL} gap-1.5 pr-4 pl-2.5 text-muted-foreground transition-colors duration-150 hover:bg-sidebar-accent`}
      title={title}
    >
      <ChevronDownIcon
        className={`size-3.5 shrink-0 transition-[rotate] duration-200 ease-out motion-reduce:transition-none ${open ? "" : "-rotate-90"}`}
      />
      <span className={labeled ? "max-w-[60%] shrink-0 truncate" : "truncate"}>{name}</span>
      {servers}
      {dotShown && <span className="ml-auto size-2 shrink-0 rounded-full bg-attention" />}
    </button>
  );
}

/** Shows one project as a header that opens and closes the list of its bots. */
/**
 * Marks a group's servers after its name. A group that this device does not have, or whose name
 * another visible group has, shows the names of its servers. Otherwise a group on more than one server
 * shows an icon. They never show together.
 */
function GroupServers({ group, label }: { group: ProjectGroup; label: GroupServersLabel | null }) {
  const list = useStore(servers.list);
  const nameOf = (key: string) => list.find((server) => server.key === key)?.name ?? key;

  if (label !== null) {
    return (
      <span className="min-w-0 truncate opacity-55" title={label.title}>
        {label.text}
      </span>
    );
  }

  const others = [...new Set(group.members.slice(1).map((member) => nameOf(member.server)))];
  if (others.length === 0) {
    return null;
  }

  return (
    <ServerIcon
      className="size-3 shrink-0 opacity-70"
      aria-label={`Also on ${others.join(" and ")}`}
    >
      <title>{`Also on ${others.join(" and ")}`}</title>
    </ServerIcon>
  );
}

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
  const serverLabel = groupServersLabel(project, serverList);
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
                  {...(project.directory === null ? {} : { title: project.directory })}
                  servers={<GroupServers group={project} label={serverLabel} />}
                  labeled={serverLabel !== null}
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
          aria-label="Search"
          className="rounded-full"
          onClick={() => setSearch({ open: true, instant: false })}
        >
          <SearchIcon />
        </Button>
        <SearchDialog
          open={search.open}
          onOpenChange={(open) => setSearch((current) => ({ ...current, open }))}
          instant={search.instant}
          commands={searchCommands}
        />

        <Button
          variant="secondary"
          size="icon"
          aria-label="New"
          className="rounded-full"
          onClick={() => setNewOpen(true)}
        >
          <PlusIcon />
        </Button>
        <NewDialog open={newOpen} onOpenChange={setNewOpen} commands={searchCommands} />

        {/* A new bot joins the project of the bot that is open, unless the operator picks another. */}
        <NewBotDialog
          open={creating === "bot"}
          onOpenChange={closeCreate}
          projectId={bots.find((bot) => bot.id === openBotId)?.projectId ?? null}
          name={newBotName}
        />
        <NewProjectDialog open={creating === "project"} onOpenChange={closeCreate} />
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

            {/* A wide window shows the empty state in the main area. On a phone the list is the home page, so it shows it here. */}
            {bots.length === 0 && !wide && (
              <div className="pt-24">
                <NoBots />
              </div>
            )}
          </div>
        </ScrollArea>

        {/* The copy under the pointer. Its rows do not animate, so it shows at once and stays still. */}
        <DragOverlay dropAnimation={reduceMotion ? null : { ...defaultDropAnimation, ...SLIDE }}>
          {draggedBot !== undefined && dragShapeOfBot !== null && (
            <DragMirror bot={draggedBot} tile={mirrorIsTile} shape={dragShapeOfBot} />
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
