import { ChevronsUpDown } from "lucide-react-native";
import {
  Children,
  createContext,
  isValidElement,
  use,
  type ReactElement,
  type ReactNode,
} from "react";
import { View, type StyleProp, type ViewStyle } from "react-native";

import { NativeMenu } from "@/components/ui/native-menu";
import { useCssVariable } from "@/hooks/use-css-variable";
import { Text } from "@/components/ui/text";

interface SelectOption {
  value: string;
  label: string;
  menuLabel: string;
  disabled: boolean;
}

interface SelectContextValue {
  value: string;
  onValueChange: (value: string) => void;
  disabled: boolean;
  options: SelectOption[];
}

const SelectContext = createContext<SelectContextValue | null>(null);

/** Collects the options from the `SelectItem` elements, because the system menu draws its own rows. */
function collectOptions(children: ReactNode): SelectOption[] {
  return Children.toArray(children).flatMap((child) => {
    if (!isValidElement(child)) {
      return [];
    }

    if (child.type === SelectItem) {
      const {
        value,
        children: label,
        menuLabel,
        disabled,
      } = (child as ReactElement<SelectItemProps>).props;

      return [{ value, label, menuLabel: menuLabel ?? label, disabled: disabled === true }];
    }

    return collectOptions((child.props as { children?: ReactNode }).children);
  });
}

/**
 * Lets the operator choose one of a few values, with the parts of the select of the web client.
 * The trigger has the look of the app, and it opens the native menu of the platform, as the Mejl
 * app does.
 */
function Select<Value extends string>({
  value,
  onValueChange,
  disabled = false,
  children,
}: {
  value: Value;
  onValueChange: (value: Value) => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  const options = collectOptions(children);

  /** The menu gives back the value of one of the items, which the caller typed. */
  const choose = (chosen: string) => onValueChange(chosen as Value);

  return (
    <SelectContext value={{ value, onValueChange: choose, disabled, options }}>
      {children}
    </SelectContext>
  );
}

/** Shows the chosen value and opens the menu. */
function SelectTrigger({
  className = "",
  style,
  fillsWidth = false,
  accessibilityLabel,
}: {
  className?: string;
  style?: StyleProp<ViewStyle>;
  /** Makes the trigger a form field: as wide as its parent, with the value at the left. */
  fillsWidth?: boolean;
  accessibilityLabel?: string;
  children?: ReactNode;
}) {
  const { value, onValueChange, disabled, options } = use(SelectContext)!;
  const mutedForeground = useCssVariable("--muted-foreground");
  const chosen = options.find((option) => option.value === value);

  const trigger = (
    <View
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      className={`h-9 flex-row items-center gap-1.5 rounded-lg px-2 ${fillsWidth ? "justify-between" : "justify-end"} ${disabled ? "opacity-50" : ""} ${className}`}
      style={style}
    >
      <Text
        numberOfLines={1}
        className={`shrink text-foreground ${fillsWidth ? "text-[15px]" : "text-base"}`}
      >
        {chosen?.label ?? ""}
      </Text>
      <ChevronsUpDown size={fillsWidth ? 16 : 14} color={mutedForeground} />
    </View>
  );

  if (disabled) {
    return trigger;
  }

  return (
    <NativeMenu
      fillsWidth={fillsWidth}
      actions={options.map((option) => ({
        id: option.value,
        title: option.menuLabel,
        state: option.value === value ? "on" : "off",
        attributes: { disabled: option.disabled },
      }))}
      onPressAction={(event) => onValueChange(event.nativeEvent.event)}
    >
      {trigger}
    </NativeMenu>
  );
}

/** Marks where the value shows in the trigger. The trigger draws it. */
function SelectValue() {
  return null;
}

/** Holds the items. The system menu draws them, so this draws nothing. */
function SelectContent(_props: { children: ReactNode }) {
  return null;
}

interface SelectItemProps {
  value: string;
  children: string;
  /** The text of the option in the menu, when it says more than the trigger shows. */
  menuLabel?: string;
  /** Shows the option, but it cannot be chosen. */
  disabled?: boolean;
}

/** Describes one option. The system menu draws it, so this draws nothing. */
function SelectItem(_props: SelectItemProps) {
  return null;
}

export { Select, SelectContent, SelectItem, SelectTrigger, SelectValue };
