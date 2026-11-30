import { Box } from "lucide-react-native";
import { Pressable, ScrollView, View } from "react-native";
import { KeyboardStickyView } from "react-native-keyboard-controller";
import { useState } from "react";
import Animated, { cubicBezier, useReducedMotion } from "react-native-reanimated";

import { Character } from "@/components/character";
import { Text } from "@/components/ui/text";
import { useCssVariable } from "@/hooks/use-css-variable";
import type { ReferencePickerState } from "@/hooks/use-reference-picker";
import { DOCK_SURFACE, useDockStyle } from "@/hooks/use-dock-style";

/** The most height of the list: four rows and a half, so the cut row shows that the list scrolls. */
const MAX_LIST_HEIGHT = 210;

/** The room that the open picker takes above the keyboard, in a screen that docks it there. */
export const PICKER_ROOM = 244;

/** How far under its place the picker starts and ends. */
const PICKER_SHIFT = 4;

/**
 * Lists the skills or bots that match what the operator types after `/` or `@`. The text field
 * keeps the focus and the keyboard, so a tap on a row only puts the reference in the text.
 */
export function ReferencePicker({ picker }: { picker: ReferencePickerState }) {
  const dockStyle = useDockStyle();
  const skillColor = useCssVariable("--skill");
  // With less motion, the picker only fades.
  const lessMotion = useReducedMotion();

  // A closed picker has no list. It keeps the last list that it showed while it fades out.
  const [shown, setShown] = useState(picker);
  if (picker.open && shown !== picker) {
    setShown(picker);
  }

  return (
    <Animated.View
      pointerEvents={picker.open ? "auto" : "none"}
      className={DOCK_SURFACE}
      style={{
        ...dockStyle,
        opacity: picker.open ? 1 : 0,
        transform: [{ translateY: picker.open || lessMotion ? 0 : PICKER_SHIFT }],
        transitionProperty: ["opacity", "transform"],
        transitionDuration: 150,
        transitionTimingFunction: cubicBezier(0.23, 1, 0.32, 1),
      }}
    >
      <ScrollView
        // The cut row at the end shows that the list scrolls, and the bar would draw over the round corner.
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        nestedScrollEnabled
        style={{ maxHeight: MAX_LIST_HEIGHT }}
        contentContainerClassName="p-1.5"
      >
        {shown.items.length === 0 && (
          <View className="min-h-11 justify-center px-2.5">
            <Text className="text-sm text-muted-foreground">{shown.emptyText}</Text>
          </View>
        )}
        {shown.items.map((item) => (
          <Pressable
            key={item.name}
            accessibilityRole="button"
            onPress={() => picker.pick(item)}
            className="min-h-11 flex-row items-center gap-2 rounded-[14px] px-2.5 active:bg-accent"
          >
            {item.bot === undefined ? (
              <Box size={18} color={skillColor} />
            ) : (
              <Character shape={item.bot.shape} color={item.bot.color} mood="idle" size={18} />
            )}
            {/* The name and the description have two sizes. They stand on one baseline. */}
            <View className="shrink flex-row items-baseline gap-2">
              <Text className="text-[15px] font-medium text-foreground">{item.name}</Text>
              <Text numberOfLines={1} className="shrink text-sm text-muted-foreground">
                {item.description}
              </Text>
            </View>
          </Pressable>
        ))}
      </ScrollView>
    </Animated.View>
  );
}

/** Puts the picker above the keyboard, for a text field in a screen that scrolls. */
export function ReferencePickerDock({ picker }: { picker: ReferencePickerState }) {
  return (
    <KeyboardStickyView
      // A closed picker lets the touches through to the screen under it.
      pointerEvents="box-none"
      style={{ position: "absolute", right: 0, bottom: 0, left: 0 }}
    >
      <View pointerEvents="box-none" className="px-3 pb-2">
        <ReferencePicker picker={picker} />
      </View>
    </KeyboardStickyView>
  );
}
