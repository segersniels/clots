import type { MenuAction } from "@expo/ui/community/menu";
import { Button, ContextMenu, Group, Host, RNHostView } from "@expo/ui/swift-ui";
import { contentShape, shapes } from "@expo/ui/swift-ui/modifiers";
import { type ComponentRef, type ReactNode, useRef, useState } from "react";
import { useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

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

/** The part of a tall bubble that is on the screen. */
interface VisiblePart {
  readonly width: number;
  readonly height: number;
  /** How much of the bubble is above the part. */
  readonly above: number;
}

/** A touch that stays this long is no scroll. The menu opens at about 500 ms, so the lifted part is ready by then. */
const PRESS_SETTLES_MS = 120;

/** The height of the header and of the message field, which cover the thread next to the safe areas. */
const THREAD_EDGE = 56;

/**
 * How much of the screen a lifted part can fill. iOS keeps room for the menu, about a third of the
 * screen, and crops all four sides of a part that is taller than the rest.
 */
const LIFTED_SHARE = 0.6;

/**
 * Keeps the copy from adding its height to the bubble in the thread. The native view takes a style,
 * but the types of `@expo/ui` leave it out.
 */
const OUT_OF_LAYOUT = { style: { position: "absolute" } } as const;

/**
 * Opens a native menu from a long press on a bubble. iOS lifts the bubble out of the thread. The menu
 * view of `@expo/ui` lifts a square around it, so this one gives the lifted bubble its own shape.
 *
 * iOS shrinks a tall bubble until it fits, and leaves the text blank that was not on the screen. So
 * a tall bubble lifts a copy of only its visible part, which keeps its size.
 */
export function BubbleMenu({ actions, disabled, children }: BubbleMenuProps) {
  const { height: windowHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const bubble = useRef<ComponentRef<typeof View>>(null);
  const press = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [tall, setTall] = useState(false);
  const [visiblePart, setVisiblePart] = useState<VisiblePart>();

  const measureVisiblePart = () =>
    bubble.current?.measureInWindow((_x, y, width, height) => {
      const top = Math.max(y, insets.top + THREAD_EDGE);
      const bottom = Math.min(y + height, windowHeight - insets.bottom - THREAD_EDGE);
      const visible = Math.max(bottom - top, 0);
      const lifted = Math.min(visible, windowHeight * LIFTED_SHARE);

      // A part that is too tall keeps the end of the message, or its start when only that is on the screen.
      const showsOnlyStart = y >= top && y + height > bottom;
      const cut = showsOnlyStart ? 0 : visible - lifted;

      setVisiblePart({ width, height: lifted, above: top - y + cut });
    });

  const endPress = () => clearTimeout(press.current);

  const menu = (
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
        {tall && !disabled && (
          <ContextMenu.Preview>
            {visiblePart !== undefined && (
              <RNHostView matchContents {...OUT_OF_LAYOUT}>
                <View
                  style={{
                    width: visiblePart.width,
                    height: visiblePart.height,
                    overflow: "hidden",
                  }}
                >
                  {/* Out of the layout, because the height of the part would cut the text short. */}
                  <View
                    style={{ position: "absolute", top: -visiblePart.above, left: 0, right: 0 }}
                  >
                    {children}
                  </View>
                </View>
              </RNHostView>
            )}
          </ContextMenu.Preview>
        )}
        <ContextMenu.Items>
          {(disabled ? [] : actions).map(({ title, image, onPress }) => (
            <Button key={title} label={title} systemImage={image} onPress={onPress} />
          ))}
        </ContextMenu.Items>
      </ContextMenu>
    </Host>
  );

  return (
    <View
      ref={bubble}
      onLayout={({ nativeEvent }) => setTall(nativeEvent.layout.height > windowHeight / 2)}
      // The copy costs as much as the bubble, so it is made for a press and not for each scroll.
      onTouchStart={() => {
        endPress();
        if (tall && !disabled) {
          press.current = setTimeout(measureVisiblePart, PRESS_SETTLES_MS);
        }
      }}
      onTouchEnd={endPress}
      onTouchCancel={endPress}
    >
      {menu}
    </View>
  );
}
