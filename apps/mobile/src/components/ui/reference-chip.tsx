import type { ReferenceKind } from "@clots/client-runtime";
import type { BotSummary } from "@clots/contracts";
import { Box } from "lucide-react-native";
import type { ReactNode } from "react";
import { Text as ReactNativeText, View } from "react-native";

import { Character } from "@/components/character";
import { fontOf } from "@/components/ui/text";
import { translucent } from "@/utils/translucent";

/** The height of a chip. It fits in a body line of 22. */
export const CHIP_HEIGHT = 20;

/** How far the letters of the app font reach above and under the baseline, as a part of the font size. The font file states them. */
const FONT_ASCENT = 1984 / 2048;
const FONT_DESCENT = 494 / 2048;

/**
 * Holds a short piece of a line of text on a rounded fill. A text in a line takes no rounded
 * corners, so the chip is a view. A view in a line does not break, so only short content fits.
 */
export function LineChip({
  fill,
  size,
  children,
}: {
  fill: string;
  /** The font size of the text around the chip. */
  size: number;
  children: ReactNode;
}) {
  // A line puts the bottom of a view on its baseline. The chip moves down by the room under the baseline of its own text, so the two baselines meet.
  const spareRoom = CHIP_HEIGHT - (FONT_ASCENT + FONT_DESCENT) * size;
  const underBaseline = FONT_DESCENT * size + spareRoom / 2;

  return (
    <View
      className="flex-row items-center gap-1 rounded-md px-1"
      style={{
        height: CHIP_HEIGHT,
        backgroundColor: fill,
        transform: [{ translateY: underBaseline }],
      }}
    >
      {children}
    </View>
  );
}

/**
 * Shows a reference to a skill or a bot as a chip in a line of text, as the web client does. The
 * chip takes the color of the text around it, so it reads in every bubble.
 */
export function ReferenceChip({
  kind,
  name,
  bot,
  color,
  size,
}: {
  kind: ReferenceKind;
  name: string;
  bot?: BotSummary | undefined;
  /** The color of the text around the chip. */
  color: string;
  /** The font size of the text around the chip. */
  size: number;
}) {
  return (
    <LineChip fill={translucent(color, 0.15)} size={size}>
      {kind === "skill" && <Box size={14} color={color} />}
      {bot !== undefined && <Character shape={bot.shape} color={bot.color} mood="idle" size={14} />}
      <ReactNativeText
        numberOfLines={1}
        style={{ ...fontOf(500, size), fontSize: size, lineHeight: CHIP_HEIGHT, color }}
      >
        {name}
      </ReactNativeText>
    </LineChip>
  );
}
