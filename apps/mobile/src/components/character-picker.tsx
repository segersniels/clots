import {
  CHARACTER_COLORS,
  CHARACTER_SHAPES,
  COLOR_HEX,
  type CharacterColor,
  type CharacterShape,
} from "@clots/character/traits";
import { Pressable, View } from "react-native";

import { Character } from "@/components/character";

/** The width of an option. Six times a sixth can round up past the width of the row, and then the sixth option wraps. */
const OPTION_WIDTH = "16.6%";

/** The shape grid and the color grid that set the character of a bot. Both stand six to a row, in the same columns. */
export function CharacterPicker({
  color,
  shape,
  onColorChange,
  onShapeChange,
}: {
  color: CharacterColor;
  shape: CharacterShape;
  onColorChange: (color: CharacterColor) => void;
  onShapeChange: (shape: CharacterShape) => void;
}) {
  return (
    <View className="gap-5">
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel="Shape"
        className="flex-row flex-wrap"
      >
        {CHARACTER_SHAPES.map((option) => (
          <Pressable
            key={option}
            accessibilityRole="radio"
            accessibilityState={{ checked: option === shape }}
            accessibilityLabel={option}
            onPress={() => onShapeChange(option)}
            // A ring and no fill, because a white character does not show on a grey tile.
            className={`h-14 items-center justify-center rounded-xl border-2 ${option === shape ? "border-bubble-sent" : "border-transparent"}`}
            style={{ width: OPTION_WIDTH }}
          >
            <Character shape={option} color={color} size={36} />
          </Pressable>
        ))}
      </View>

      <View
        accessibilityRole="radiogroup"
        accessibilityLabel="Color"
        className="flex-row flex-wrap"
      >
        {CHARACTER_COLORS.map((option) => (
          <Pressable
            key={option}
            accessibilityRole="radio"
            accessibilityState={{ checked: option === color }}
            accessibilityLabel={option}
            onPress={() => onColorChange(option)}
            className="h-11 items-center justify-center"
            style={{ width: OPTION_WIDTH }}
          >
            <View
              className={`size-9 rounded-full border-2 p-[3px] ${option === color ? "border-bubble-sent" : "border-transparent"}`}
            >
              <View
                className="flex-1 rounded-full"
                style={{ backgroundColor: COLOR_HEX[option] }}
              />
            </View>
          </Pressable>
        ))}
      </View>
    </View>
  );
}
