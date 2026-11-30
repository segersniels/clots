import type { BotSummary } from "@clots/contracts";
import { useEffect, useState } from "react";

import { drawCharacterPicture } from "@/components/character";

/** The drawings of the characters, by shape and color. A character has one drawing for all messages. */
const DRAWINGS = new Map<string, Promise<string>>();

/**
 * Draws the character of each bot as a picture. Gives the pictures by the name of the bot. A bot
 * has no picture until its drawing is ready.
 */
export function useCharacterPictures(bots: ReadonlyArray<BotSummary>) {
  const [pictures, setPictures] = useState<ReadonlyMap<string, string>>(new Map());

  useEffect(() => {
    let cancelled = false;

    for (const bot of bots) {
      const key = `${bot.shape}:${bot.color}`;
      const drawing = DRAWINGS.get(key) ?? drawCharacterPicture(bot.shape, bot.color);
      DRAWINGS.set(key, drawing);

      void drawing.then((picture) => {
        if (!cancelled) {
          setPictures((drawn) => new Map(drawn).set(bot.name, picture));
        }
      });
    }

    return () => {
      cancelled = true;
    };
  }, [bots]);

  return pictures;
}
