import { MenuView, type MenuComponentProps } from "@expo/ui/community/menu";

/** The props of the menu. With `fillsWidth`, the trigger takes the width that its parent gives it, as a form field does. */
export type NativeMenuProps = MenuComponentProps & { fillsWidth?: boolean };

/** Opens a native menu from its child. The menu view of iOS takes the width of its parent by itself. */
export function NativeMenu({ fillsWidth: _fillsWidth, ...props }: NativeMenuProps) {
  return <MenuView {...props} />;
}
