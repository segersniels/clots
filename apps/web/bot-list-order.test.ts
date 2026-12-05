import type { BotGroups } from "@clots/client-runtime";
import type { BotId } from "@clots/contracts";
import type { CollisionDetection } from "@dnd-kit/core";
import { describe, expect, test } from "bun:test";

import {
  groupDropId,
  groupOf,
  groupOfSortId,
  groupSortId,
  isGroupDropId,
  isGroupSortId,
  moveToGroup,
  nearestToPointer,
  orderAfterDrop,
  orderAfterGroupDrop,
  placeInList,
} from "./src/components/bot-list-order.ts";

const [a, b, c, d] = ["a", "b", "c", "d"] as Array<BotId>;
const groups: BotGroups = { pinned: [], personal: [a, b], web: [c, d], empty: [] };

/** A rectangle on the page, as dnd-kit measures a row. */
interface Rect {
  readonly top: number;
  readonly left: number;
  readonly width: number;
  readonly height: number;
}

/** Builds the arguments of a collision detection from the rectangles of the rows and the pointer. */
const collisionArgs = (
  rects: Readonly<Record<string, Rect>>,
  pointer: { x: number; y: number } | null,
  activeId = "dragged",
) =>
  ({
    active: { id: activeId },
    pointerCoordinates: pointer,
    droppableContainers: Object.keys(rects).map((id) => ({ id })),
    droppableRects: new Map(
      Object.entries(rects).map(([id, rect]) => [
        id,
        { ...rect, right: rect.left + rect.width, bottom: rect.top + rect.height },
      ]),
    ),
  }) as unknown as Parameters<CollisionDetection>[0];

/** Lists the ids that a collision detection aims at, the best one first. */
const idsOf = (collisions: ReturnType<CollisionDetection>) =>
  collisions.map((collision) => String(collision.id));

describe("the ids of a group", () => {
  test("a drop area and a dragged group have ids that differ from each other", () => {
    expect(isGroupDropId(groupDropId("web"))).toBe(true);
    expect(isGroupSortId(groupSortId("web"))).toBe(true);
    expect(isGroupSortId(groupDropId("web"))).toBe(false);
    expect(isGroupDropId(groupSortId("web"))).toBe(false);
    expect(isGroupDropId("web")).toBe(false);
  });

  test("the id of a dragged group gives the group back", () => {
    expect(groupOfSortId(groupSortId("web"))).toBe("web");
  });
});

describe("groupOf", () => {
  test("finds the group that holds a bot", () => {
    expect(groupOf(groups, c)).toBe("web");
  });

  test("reads the group of a drop area, also when the group is empty or unknown", () => {
    expect(groupOf(groups, groupDropId("empty"))).toBe("empty");
    expect(groupOf(groups, groupDropId("gone"))).toBe("gone");
  });

  test("finds no group for a bot that is in none", () => {
    expect(groupOf(groups, "stranger")).toBeUndefined();
  });
});

describe("moveToGroup", () => {
  test("puts the bot in the place of the row that the pointer is over", () => {
    expect(moveToGroup(groups, a, "personal", "web", d)).toEqual({
      ...groups,
      personal: [b],
      web: [c, a, d],
    });
  });

  test("puts the bot last when the pointer is over the drop area of the group", () => {
    expect(moveToGroup(groups, a, "personal", "web", groupDropId("web")).web).toEqual([c, d, a]);
  });

  test("makes the bot the only row of an empty group", () => {
    expect(moveToGroup(groups, a, "personal", "empty", groupDropId("empty")).empty).toEqual([a]);
  });

  test("keeps the given groups as they were", () => {
    moveToGroup(groups, a, "personal", "web", d);

    expect(groups.personal).toEqual([a, b]);
    expect(groups.web).toEqual([c, d]);
  });
});

describe("orderAfterDrop", () => {
  test("moves the bot to the place of the row that it was dropped on", () => {
    expect(orderAfterDrop([a, b, c], a, c)).toEqual([b, c, a]);
    expect(orderAfterDrop([a, b, c], c, a)).toEqual([c, a, b]);
  });

  test("keeps the order when the bot is dropped on nothing or on a drop area", () => {
    const rows = [a, b, c];

    expect(orderAfterDrop(rows, a, null)).toBe(rows);
    expect(orderAfterDrop(rows, a, groupDropId("personal"))).toBe(rows);
  });
});

describe("orderAfterGroupDrop", () => {
  test("moves the group to the place of the group that it was dropped on", () => {
    expect(orderAfterGroupDrop(["web", "personal", "api"], "api", "web")).toEqual([
      "api",
      "web",
      "personal",
    ]);
  });

  test("moves nothing when the group is dropped on itself or on an unknown group", () => {
    expect(orderAfterGroupDrop(["web", "personal"], "web", "web")).toBeNull();
    expect(orderAfterGroupDrop(["web", "personal"], "web", "gone")).toBeNull();
    expect(orderAfterGroupDrop(["web", "personal"], "gone", "web")).toBeNull();
  });
});

describe("nearestToPointer", () => {
  const rects = {
    left: { top: 0, left: 0, width: 100, height: 100 },
    right: { top: 0, left: 200, width: 100, height: 100 },
  };

  test("aims at the rectangle under the pointer first", () => {
    expect(idsOf(nearestToPointer(collisionArgs(rects, { x: 250, y: 50 })))).toEqual([
      "right",
      "left",
    ]);
  });

  test("aims at the nearest rectangle when the pointer is over none", () => {
    expect(idsOf(nearestToPointer(collisionArgs(rects, { x: 130, y: 300 })))[0]).toBe("left");
  });

  test("aims at nothing without a pointer", () => {
    expect(nearestToPointer(collisionArgs(rects, null))).toEqual([]);
  });
});

describe("placeInList", () => {
  // The second row is tall, as a bot with open clones is.
  const rects = {
    first: { top: 0, left: 0, width: 200, height: 50 },
    second: { top: 50, left: 0, width: 200, height: 200 },
    third: { top: 250, left: 0, width: 200, height: 50 },
  };

  test("aims at the first row whose middle is not above the pointer", () => {
    expect(idsOf(placeInList(collisionArgs(rects, { x: 10, y: 10 })))).toEqual(["first"]);
    expect(idsOf(placeInList(collisionArgs(rects, { x: 10, y: 100 })))).toEqual(["second"]);
    expect(idsOf(placeInList(collisionArgs(rects, { x: 10, y: 200 })))).toEqual(["third"]);
  });

  test("aims at nothing after the last row of a list that the dragged item is not in", () => {
    expect(placeInList(collisionArgs(rects, { x: 10, y: 290 }))).toEqual([]);
  });

  test("does not count the dragged row itself, so the row can land in the last place", () => {
    expect(idsOf(placeInList(collisionArgs(rects, { x: 10, y: 290 }, "first")))).toEqual(["third"]);
  });

  test("aims at nothing without a pointer", () => {
    expect(placeInList(collisionArgs(rects, null))).toEqual([]);
  });
});
