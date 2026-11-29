import { CHARACTER_COLORS, CHARACTER_SHAPES, COLOR_HEX } from "@clots/character/traits";
import type { CharacterColor, CharacterShape } from "@clots/character/traits";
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
    <View className="gap-6">
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel="Shape"
        className="flex-row flex-wrap"
      >
        {CHARACTER_SHAPES.map((option) => (
          <View key={option} className="w-1/6 items-center py-1">
            <Pressable
              accessibilityRole="radio"
              accessibilityState={{ checked: option === shape }}
              accessibilityLabel={option}
              onPress={() => onShapeChange(option)}
              className={`size-12 items-center justify-center rounded-xl ${option === shape ? "bg-muted" : ""}`}
            >
              <Character shape={option} color={color} size={38} />
            </Pressable>
          </View>
        ))}
      </View>

      <View
        accessibilityRole="radiogroup"
        accessibilityLabel="Color"
        className="flex-row flex-wrap justify-center gap-x-2 gap-y-1.5"
      >
        {CHARACTER_COLORS.map((option) => (
          <Pressable
            key={option}
            accessibilityRole="radio"
            accessibilityState={{ checked: option === color }}
            accessibilityLabel={option}
            onPress={() => onColorChange(option)}
            hitSlop={4}
            // A soft ring marks the chosen color without competing with it.
            className={`size-10 items-center justify-center rounded-full border-2 ${option === color ? "border-ring" : "border-transparent"}`}
          >
            <View className="size-7 rounded-full" style={{ backgroundColor: COLOR_HEX[option] }} />
          </Pressable>
        ))}
      </View>
    </View>
  );
}
