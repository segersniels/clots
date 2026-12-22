import { MenuView, type MenuComponentProps } from "@expo/ui/community/menu";

/** The props of the menu. */
export type NativeMenuProps = MenuComponentProps & {
  /** The trigger takes the width that its parent gives it, as a form field does. */
  fillsWidth?: boolean;
  /**
   * The trigger keeps its own size and stays out of the menu of Android, which mounts only while it
   * is open. For a trigger that a long list repeats, such as a message. The menu lines up with this
   * side of the trigger.
   */
  standsAlone?: "left" | "right";
};

/** Opens a native menu from its child. The menu view of iOS takes the width of its parent by itself. */
export function NativeMenu({
  fillsWidth: _fillsWidth,
  standsAlone: _standsAlone,
  ...props
}: NativeMenuProps) {
  return <MenuView {...props} />;
}
