import type { MenuAction } from "@expo/ui/community/menu";
import {
  Box,
  DropdownMenu,
  DropdownMenuItem,
  HorizontalDivider,
  Host,
  RNHostView,
  Text,
} from "@expo/ui/jetpack-compose";
import { fillMaxSize } from "@expo/ui/jetpack-compose/modifiers";
import {
  Bell,
  BellDot,
  BellOff,
  BellRing,
  ChevronRight,
  CircleCheck,
  Copy,
  CornerDownRight,
  FileText,
  Folder,
  FolderInput,
  FolderPlus,
  FolderX,
  Image,
  Pencil,
  Pin,
  PinOff,
  TextSelect,
  UserRoundPlus,
  UserRoundX,
  type LucideIcon,
} from "lucide-react-native";
import { cloneElement, Fragment, isValidElement, useState, type ReactElement } from "react";
import { Pressable, View } from "react-native";

import { useCssVariable } from "@/hooks/use-css-variable";

import type { NativeMenuProps } from "./native-menu";

const MENU_CORNER_RADIUS = 16;
const MENU_ICON_SIZE = 20;

/** The space between a menu and a trigger that stands alone. */
const STANDS_ALONE_GAP = 8;

/** Longer than the exit animation of the menu, so a menu that stands alone never leaves before it ends. */
const MENU_EXIT_MS = 200;

/** The icons of the menu actions. An action names an SF Symbol for iOS, and Android draws the matching icon of the app. */
const MENU_ICONS: Record<string, LucideIcon> = {
  "person.badge.plus": UserRoundPlus,
  "folder.badge.plus": FolderPlus,
  "bell.badge": BellDot,
  bell: Bell,
  "bell.slash": BellOff,
  "bell.and.waves.left.and.right": BellRing,
  "checkmark.circle": CircleCheck,
  pin: Pin,
  "pin.slash": PinOff,
  folder: Folder,
  "arrow.forward.folder": FolderInput,
  "person.fill.xmark": UserRoundX,
  pencil: Pencil,
  "folder.badge.minus": FolderX,
  photo: Image,
  doc: FileText,
  "arrowshape.turn.up.left": CornerDownRight,
  "doc.on.doc": Copy,
  "text.viewfinder": TextSelect,
};

const isInlineGroup = (action: MenuAction) =>
  Boolean(action.displayInline && action.subactions?.length);

/**
 * Opens a native menu from its child. This is a trimmed copy of the Android `MenuView` in
 * `@expo/ui` (`src/community/menu/MenuView.android.tsx`), as the Mejl app has it. The copy sets
 * the app colors; without them, the Material You wallpaper colors show in the menu. The copy also
 * opens the menu from a pressable trigger; in the original, a pressable trigger takes the touch
 * and the menu stays closed. It supports items, inline groups and one level of submenu.
 */
export function NativeMenu({
  actions,
  children,
  fillsWidth = false,
  onCloseMenu,
  onOpenMenu,
  onPressAction,
  shouldOpenOnLongPress = false,
  standsAlone,
  style,
  testID,
}: NativeMenuProps) {
  const [expanded, setExpanded] = useState(false);
  // A menu that opens again while it closes is a new opening, so the end of the old one does not take it away.
  const [openings, setOpenings] = useState(0);
  const [endedOpenings, setEndedOpenings] = useState(0);
  // An item with a submenu shows its choices in place of the menu.
  const [submenu, setSubmenu] = useState<MenuAction | null>(null);
  const popover = useCssVariable("--popover");
  const foreground = useCssVariable("--foreground");
  const mutedForeground = useCssVariable("--muted-foreground");
  const destructive = useCssVariable("--destructive");
  const border = useCssVariable("--border");

  const open = () => {
    setOpenings(openings + 1);
    setExpanded(true);
    onOpenMenu?.();
  };

  const dismiss = () => {
    setExpanded(false);
    setSubmenu(null);
    setTimeout(() => setEndedOpenings(openings), MENU_EXIT_MS);
    onCloseMenu?.();
  };

  const renderItem = (action: MenuAction) => {
    if (action.attributes?.hidden) {
      return null;
    }

    const id = action.id ?? action.title;
    const textColor = action.attributes?.destructive ? destructive : foreground;
    const MenuIcon = typeof action.image === "string" ? MENU_ICONS[action.image] : undefined;

    return (
      <DropdownMenuItem
        key={id}
        elementColors={{ textColor, disabledTextColor: mutedForeground }}
        enabled={!action.attributes?.disabled}
        onClick={() => {
          if (action.subactions?.length) {
            setSubmenu(action);

            return;
          }

          onPressAction?.({ nativeEvent: { event: id } });
          dismiss();
        }}
      >
        <DropdownMenuItem.Text>
          <Text>{action.title}</Text>
        </DropdownMenuItem.Text>
        {MenuIcon !== undefined && (
          <DropdownMenuItem.LeadingIcon>
            <RNHostView matchContents>
              <MenuIcon size={MENU_ICON_SIZE} color={textColor} />
            </RNHostView>
          </DropdownMenuItem.LeadingIcon>
        )}
        {action.subactions?.length ? (
          <DropdownMenuItem.TrailingIcon>
            <RNHostView matchContents>
              <ChevronRight size={MENU_ICON_SIZE} color={textColor} />
            </RNHostView>
          </DropdownMenuItem.TrailingIcon>
        ) : null}
        {action.state === "on" && (
          <DropdownMenuItem.TrailingIcon>
            <Text>✓</Text>
          </DropdownMenuItem.TrailingIcon>
        )}
      </DropdownMenuItem>
    );
  };

  const renderAction = (action: MenuAction, index: number) => {
    const previous = actions[index - 1];
    // A divider separates an inline group from its neighbors, but never sits at an edge of the menu.
    const divided = previous !== undefined && (isInlineGroup(action) || isInlineGroup(previous));

    return (
      <Fragment key={action.id ?? action.title}>
        {divided && <HorizontalDivider color={border} />}
        {isInlineGroup(action) ? action.subactions!.map(renderItem) : renderItem(action)}
      </Fragment>
    );
  };

  // A long-press trigger is a pressable itself, so it takes the long press and keeps its own press.
  const trigger =
    shouldOpenOnLongPress && isValidElement<{ onLongPress: () => void }>(children) ? (
      cloneElement(children, { onLongPress: open })
    ) : (
      <Pressable android_disableSound onPress={open}>
        {children}
      </Pressable>
    );

  // A long-press trigger is a row or a tile, which fills the width that its parent gives it.
  const matchContents = shouldOpenOnLongPress || fillsWidth ? { vertical: true } : true;

  const renderMenu = (anchor: ReactElement) => (
    <DropdownMenu
      color={popover}
      cornerRadius={MENU_CORNER_RADIUS}
      expanded={expanded}
      onDismissRequest={dismiss}
    >
      <DropdownMenu.Trigger>{anchor}</DropdownMenu.Trigger>
      <DropdownMenu.Items>
        {submenu === null ? actions.map(renderAction) : submenu.subactions!.map(renderItem)}
      </DropdownMenu.Items>
    </DropdownMenu>
  );

  if (standsAlone !== undefined) {
    return (
      <View style={style} testID={testID}>
        {trigger}
        {/* The menu opens from an empty box behind which the trigger lies, so the trigger never moves into the menu. */}
        {openings !== endedOpenings && (
          <View
            pointerEvents="none"
            style={{
              position: "absolute",
              top: -STANDS_ALONE_GAP,
              bottom: -STANDS_ALONE_GAP,
              [standsAlone]: 0,
              // The menu starts at the left edge of a wide box, so a box on the right is only a line.
              width: standsAlone === "right" ? 1 : "100%",
            }}
          >
            <Host style={{ flex: 1 }}>{renderMenu(<Box modifiers={[fillMaxSize()]} />)}</Host>
          </View>
        )}
      </View>
    );
  }

  return (
    <View style={style} testID={testID}>
      <Host matchContents={matchContents}>
        {renderMenu(<RNHostView matchContents={matchContents}>{trigger}</RNHostView>)}
      </Host>
    </View>
  );
}
