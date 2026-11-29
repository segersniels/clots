import {
  CHARACTER_COLORS,
  CHARACTER_SHAPES,
  COLOR_HEX,
  type CharacterColor,
  type CharacterShape,
} from "@clots/character/traits";
import { Pressable, View } from "react-native";

import { Character } from "@/components/character";

/** The shape grid and the color row that set the character of a bot. */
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
            className={`h-14 w-1/6 items-center justify-center rounded-xl ${option === shape ? "bg-muted" : ""}`}
          >
            <Character shape={option} color={color} size={36} />
          </Pressable>
        ))}
      </View>

      <View
        accessibilityRole="radiogroup"
        accessibilityLabel="Color"
        className="flex-row flex-wrap justify-center gap-x-4 gap-y-3"
      >
        {CHARACTER_COLORS.map((option) => (
          <Pressable
            key={option}
            accessibilityRole="radio"
            accessibilityState={{ checked: option === color }}
            accessibilityLabel={option}
            onPress={() => onColorChange(option)}
            hitSlop={6}
            // A soft ring marks the chosen color without competing with it.
            className={`size-9 items-center justify-center rounded-full border-[1.5px] ${option === color ? "border-foreground/40" : "border-transparent"}`}
          >
            <View className="size-7 rounded-full" style={{ backgroundColor: COLOR_HEX[option] }} />
          </Pressable>
        ))}
      </View>
    </View>
  );
}
