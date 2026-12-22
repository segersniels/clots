import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import type { ReactNode } from "react";
import { View } from "react-native";

import { BubbleMenu, type BubbleMenuAction } from "@/components/ui/bubble-menu";

/**
 * Opens the actions of a message from a long press on its bubble. The activity of the bot has no
 * text, so it has no menu. It still goes through here, so the bubble stays the same view when the
 * activity grows into the reply.
 */
export function MessageMenu({
  text,
  side,
  selecting,
  onSelectText,
  children,
}: {
  text: string | undefined;
  /** The side of the thread that the bubble is on. */
  side: "left" | "right";
  /** The operator selects text in the bubble, so a long press belongs to the selection. */
  selecting: boolean;
  onSelectText: () => void;
  children: ReactNode;
}) {
  const copy = (message: string) => {
    void Haptics.selectionAsync();
    void Clipboard.setStringAsync(message);
  };

  const actions: BubbleMenuAction[] =
    text === undefined
      ? []
      : [
          { title: "Copy", image: "doc.on.doc", onPress: () => copy(text) },
          { title: "Select text", image: "text.viewfinder", onPress: onSelectText },
        ];

  return (
    <View
      /**
       * A touch in the thread ends the selection, but a touch in the bubble itself only changes it.
       * The handler stays on, because a wrapper that gets or loses one mounts the bubble again.
       */
      onTouchStart={(event) => {
        if (selecting) {
          event.stopPropagation();
        }
      }}
    >
      <BubbleMenu actions={actions} disabled={text === undefined || selecting} side={side}>
        {children}
      </BubbleMenu>
    </View>
  );
}
