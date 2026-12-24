import type { BotSummary } from "@clots/contracts";
import { useSyncExternalStore } from "react";

import { drawCharacterPicture } from "@/components/character";

/** The characters whose drawing started, by shape and color. A character has one drawing for all messages. */
const STARTED = new Set<string>();

/** The finished drawings, by shape and color. A new drawing makes a new map, so React sees the change. */
let drawings: ReadonlyMap<string, string> = new Map();

/** The hooks that wait for a drawing. */
const listeners = new Set<() => void>();

/**
 * Draws the character of each bot as a picture. Gives the pictures by the name of the bot. The
 * first bot with a name wins. A bot has no picture until its drawing is ready.
 */
export function useCharacterPictures(bots: ReadonlyArray<BotSummary>) {
  const subscribe = (onDrawn: () => void) => {
    listeners.add(onDrawn);

    for (const bot of bots) {
      const key = `${bot.shape}:${bot.color}`;
      if (STARTED.has(key)) {
        continue;
      }

      STARTED.add(key);
      void drawCharacterPicture(bot.shape, bot.color).then((picture) => {
        drawings = new Map(drawings).set(key, picture);
        listeners.forEach((listener) => listener());
      });
    }

    return () => {
      listeners.delete(onDrawn);
    };
  };

  const drawn = useSyncExternalStore(subscribe, () => drawings);
  const pictures = new Map<string, string>();

  for (const bot of bots) {
    const picture = drawn.get(`${bot.shape}:${bot.color}`);
    if (picture !== undefined && !pictures.has(bot.name)) {
      pictures.set(bot.name, picture);
    }
  }

  return pictures as ReadonlyMap<string, string>;
}
