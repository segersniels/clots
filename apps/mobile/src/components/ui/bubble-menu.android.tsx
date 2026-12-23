import * as Haptics from "expo-haptics";
import { Pressable } from "react-native";
import { KeyboardController } from "react-native-keyboard-controller";

import type { BubbleMenuProps } from "./bubble-menu";
import { NativeMenu } from "./native-menu";

/** Opens a native menu from a long press on a bubble. Android shows the menu at the bubble, which stays in its place. */
export function BubbleMenu({ actions, disabled, side, children }: BubbleMenuProps) {
  return (
    <NativeMenu
      shouldOpenOnLongPress
      standsAlone={side}
      actions={actions.map(({ title, image }) => ({ id: title, title, image }))}
      // iOS gives this tick itself.
      onOpenMenu={() => void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)}
      onPressAction={({ nativeEvent }) =>
        actions.find((action) => action.title === nativeEvent.event)?.onPress()
      }
    >
      <Pressable
        accessible={false}
        android_disableSound
        disabled={disabled}
        // The system draws a gray band over a bubble that takes the focus of a hardware keyboard.
        focusable={false}
        // This pressable takes the tap from the thread, which closes the keyboard.
        onPress={() => void KeyboardController.dismiss()}
      >
        {children}
      </Pressable>
    </NativeMenu>
  );
}
