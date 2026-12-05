import type { BotGroups as Groups } from "@clots/client-runtime";
import type { BotId } from "@clots/contracts";
import type { CollisionDetection, UniqueIdentifier } from "@dnd-kit/core";
import { arrayMove } from "@dnd-kit/sortable";

/** Starts the id of the drop area of a group. */
const DROP_PREFIX = "group:";

/** Starts the id of a group that the operator drags by its header. */
const SORT_PREFIX = "section:";

/** Gives the drop area of a group an id that cannot be the id of a bot. */
export const groupDropId = (group: string) => `${DROP_PREFIX}${group}`;

/** Checks whether an id belongs to the drop area of a group and not to a bot. */
export const isGroupDropId = (id: UniqueIdentifier) => String(id).startsWith(DROP_PREFIX);

/** Gives a group, which the operator drags by its header, an id that cannot be the id of a bot or a drop area. */
export const groupSortId = (group: string) => `${SORT_PREFIX}${group}`;

/** Checks whether an id belongs to a dragged group and not to a bot. */
export const isGroupSortId = (id: UniqueIdentifier) => String(id).startsWith(SORT_PREFIX);

/** Reads the group from the id that `groupSortId` gave it. */
export const groupOfSortId = (id: UniqueIdentifier) => String(id).slice(SORT_PREFIX.length);

/**
 * Aims at the tile or drop area under the pointer, or at the nearest one. The dragged copy changes
 * its shape between a row and a tile, so the place of the copy does not tell where the operator aims.
 */
export const nearestToPointer: CollisionDetection = ({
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
export const placeInList: CollisionDetection = ({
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

/** Finds the group of a bot row, or of the drop area of a group. */
export function groupOf(groups: Groups, id: UniqueIdentifier) {
  const name = String(id);
  if (isGroupDropId(id)) {
    return name.slice(DROP_PREFIX.length);
  }

  return Object.keys(groups).find((group) => groups[group]?.includes(name as BotId));
}

/**
 * Moves a bot from its group into another group. The bot takes the place of the row that the pointer
 * is over, or the last place when the pointer is over the drop area of the group.
 */
export function moveToGroup(
  groups: Groups,
  botId: BotId,
  from: string,
  to: string,
  overId: UniqueIdentifier,
): Groups {
  const target = [...(groups[to] ?? [])];
  const overIndex = target.indexOf(overId as BotId);
  target.splice(overIndex === -1 ? target.length : overIndex, 0, botId);

  return {
    ...groups,
    [from]: (groups[from] ?? []).filter((other) => other !== botId),
    [to]: target,
  };
}

/** Orders the rows of a group after a drop. The dropped bot takes the place of the row that it was dropped on. */
export function orderAfterDrop(
  rows: ReadonlyArray<BotId>,
  botId: BotId,
  overId: UniqueIdentifier | null,
) {
  const overIndex = overId === null ? -1 : rows.indexOf(overId as BotId);

  return overIndex === -1 ? rows : arrayMove([...rows], rows.indexOf(botId), overIndex);
}

/**
 * Orders the groups after a dragged group is dropped on another group. Returns nothing when the drop
 * moves no group.
 */
export function orderAfterGroupDrop(
  order: ReadonlyArray<string>,
  group: string,
  overGroup: string,
): ReadonlyArray<string> | null {
  const from = order.indexOf(group);
  const to = order.indexOf(overGroup);
  if (from === -1 || to === -1 || from === to) {
    return null;
  }

  return arrayMove([...order], from, to);
}
