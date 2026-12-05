import { Character } from "@clots/character";
import { moodOf, PERSONAL, PINNED, type BotGroups as Groups } from "@clots/client-runtime";
import type { BotId, BotSummary } from "@clots/contracts";
import {
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { useState, type Dispatch, type ReactNode, type SetStateAction } from "react";

import { client } from "../client.ts";
import {
  groupOf,
  groupOfSortId,
  isGroupDropId,
  isGroupSortId,
  moveToGroup,
  nearestToPointer,
  orderAfterDrop,
  orderAfterGroupDrop,
  placeInList,
} from "./bot-list-order.ts";

/** The height of a bot row: 8 px above and below its 36 px character. */
const ROW_HEIGHT = 52;

/** The size of the character in a row and in a tile. */
export const CHARACTER_SIZE = 36;

/** The top left of the character in a row. */
const ROW_CHARACTER = { x: 10, y: 8 };

/** The height of a tile's content: the character, a 4 px gap and the 16 px name line. */
const TILE_CONTENT_HEIGHT = 56;

/** How long a dropped order stays after its save ended, so the store has time to show it. */
const RELEASE_MS = 2000;

/**
 * Lets go of a dropped order after a short time, unless a later drop took its place. A failed call,
 * or an item that came or went meanwhile, must not hold the dropped order forever.
 */
function releaseLater<Order>(setOverride: Dispatch<SetStateAction<Order | null>>, dropped: Order) {
  setTimeout(() => setOverride((current) => (current === dropped ? null : current)), RELEASE_MS);
}

/** The sizes and the grab point of a dragged bot, which the dragged copy needs to change between a row and a tile. */
export interface DragShape {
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
export function dragShape({ activatorEvent }: DragStartEvent, fromTile: boolean): DragShape {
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
 * `children` is the row of the bot.
 */
export function DragMirror({
  bot,
  tile,
  shape,
  children,
}: {
  bot: BotSummary;
  tile: boolean;
  shape: DragShape;
  children: ReactNode;
}) {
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
        {children}
      </div>
      <span
        style={{ transform: `translate(${character.x}px, ${character.y}px)` }}
        className="absolute top-0 left-0 z-2 flex transition-transform duration-250 ease-out motion-reduce:transition-none"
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
export function useBotDrag(storeGroups: Groups, botsById: ReadonlyMap<BotId, BotSummary>) {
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
    const zones = args.droppableContainers.filter((container) => isGroupDropId(container.id));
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

    setOverride(moveToGroup(groups, active.id as BotId, from, to, over.id));
  };

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    setDragged(null);

    const group = groupOf(groups, active.id);
    if (dragged === null || group === undefined) {
      return setOverride(null);
    }

    const overId = over === null ? null : over.id;
    const order = orderAfterDrop(groups[group] ?? [], active.id as BotId, overId);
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
    })().finally(() => releaseLater(setOverride, dropped));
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
 * Lets the operator drag a group by its header to another place in the sidebar. Until the store
 * shows the new order, the list shows the dropped order instead of the store order.
 */
export function useGroupDrag(storeOrder: ReadonlyArray<string>) {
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

  const onDragStart = ({ active }: DragStartEvent) => setDraggedGroup(groupOfSortId(active.id));

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    setDraggedGroup(null);
    if (over === null) {
      return;
    }

    const dropped = orderAfterGroupDrop(order, groupOfSortId(active.id), groupOfSortId(over.id));
    if (dropped === null) {
      return;
    }

    setOverride(dropped);

    const projectIds = dropped.filter((group) => group !== PERSONAL);
    void client
      .reorderProjects(projectIds, dropped.indexOf(PERSONAL))
      .finally(() => releaseLater(setOverride, dropped));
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
