import {
  CHARACTER_COLORS,
  CHARACTER_SHAPES,
  COLOR_HEX,
  type CharacterColor,
  type CharacterShape,
} from "@clots/character/traits";
import { Pressable, View } from "react-native";

import { Character } from "@/components/character";
import { useCssVariable } from "@/hooks/use-css-variable";
import { translucent } from "@/utils/translucent";

/** The shape grid and the color row that set the character of a bot. The shapes stand six to a row, and the colors share one row. */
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
  const foreground = useCssVariable("--foreground");
  const ring = translucent(foreground, 0.4);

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
            className={`h-14 items-center justify-center rounded-xl ${option === shape ? "bg-muted" : ""}`}
            // Six times a sixth can round up past the width of the row, and then the sixth shape wraps.
            style={{ width: "16.6%" }}
          >
            <Character shape={option} color={color} size={36} />
          </Pressable>
        ))}
      </View>

      <View accessibilityRole="radiogroup" accessibilityLabel="Color" className="flex-row">
        {CHARACTER_COLORS.map((option) => (
          // Each color takes an equal part of the row, so all of them fit on a narrow phone.
          <View key={option} className="flex-1 items-center">
            <Pressable
              accessibilityRole="radio"
              accessibilityState={{ checked: option === color }}
              accessibilityLabel={option}
              onPress={() => onColorChange(option)}
              hitSlop={{ top: 8, bottom: 8 }}
              // A soft ring marks the chosen color without competing with it.
              className="aspect-square w-full max-w-9 rounded-full border-[1.5px] p-[3px]"
              style={{ borderColor: option === color ? ring : "transparent" }}
            >
              <View
                className="flex-1 rounded-full"
                style={{ backgroundColor: COLOR_HEX[option] }}
              />
            </Pressable>
          </View>
        ))}
      </View>
    </View>
  );
}
