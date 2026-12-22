import type { MenuAction } from "@expo/ui/community/menu";
import { Button, ContextMenu, Group, Host, RNHostView } from "@expo/ui/swift-ui";
import { contentShape, shapes } from "@expo/ui/swift-ui/modifiers";
import type { ReactNode } from "react";

/** One action of the menu of a bubble. */
export interface BubbleMenuAction {
  readonly title: string;
  readonly image: Extract<MenuAction["image"], string>;
  readonly onPress: () => void;
}

export interface BubbleMenuProps {
  readonly actions: ReadonlyArray<BubbleMenuAction>;
  /** A long press opens nothing. */
  readonly disabled: boolean;
  /** The side of the thread that the bubble is on. Android lines the menu up with it, and iOS does this itself. */
  readonly side: "left" | "right";
  /** The bubble, with corners of 22. */
  readonly children: ReactNode;
}

/**
 * Opens a native menu from a long press on a bubble. iOS lifts the bubble out of the thread. The menu
 * view of `@expo/ui` lifts a square around it, so this one gives the lifted bubble its own shape.
 */
export function BubbleMenu({ actions, disabled, children }: BubbleMenuProps) {
  return (
    <Host ignoreSafeArea="all">
      <ContextMenu>
        <ContextMenu.Trigger>
          <Group
            modifiers={[
              contentShape(
                shapes.roundedRectangle({ cornerRadius: 22, roundedCornerStyle: "continuous" }),
                "contextMenuPreview",
              ),
            ]}
          >
            <RNHostView matchContents boundedByHost>
              <>{children}</>
            </RNHostView>
          </Group>
        </ContextMenu.Trigger>
        <ContextMenu.Items>
          {(disabled ? [] : actions).map(({ title, image, onPress }) => (
            <Button key={title} label={title} systemImage={image} onPress={onPress} />
          ))}
        </ContextMenu.Items>
      </ContextMenu>
    </Host>
  );
}
