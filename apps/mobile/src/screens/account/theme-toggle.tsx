import * as Haptics from "expo-haptics";
import { Monitor, Moon, Sun, type LucideIcon } from "lucide-react-native";
import { Pressable, View } from "react-native";

import { useCssVariable } from "@/hooks/use-css-variable";
import { useStore } from "@/hooks/use-store";
import { setTheme, theme, type Theme } from "@/utils/theme";
import { translucent } from "@/utils/translucent";

/** The choices of the toggle, in the order of the web client. */
const CHOICES: ReadonlyArray<{ value: Theme; label: string; icon: LucideIcon }> = [
  { value: "system", label: "System theme", icon: Monitor },
  { value: "light", label: "Light theme", icon: Sun },
  { value: "dark", label: "Dark theme", icon: Moon },
];

/** Lets the operator choose the theme of this phone: that of the system, light or dark. */
export function ThemeToggle() {
  const chosen = useStore(theme);
  const muted = useCssVariable("--muted");
  const foreground = useCssVariable("--foreground");
  const mutedForeground = useCssVariable("--muted-foreground");

  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel="Theme"
      className="flex-row rounded-[10px] p-0.5"
      style={{ backgroundColor: translucent(muted, 0.7) }}
    >
      {CHOICES.map(({ value, label, icon: Icon }) => {
        const selected = value === chosen;

        return (
          <Pressable
            key={value}
            accessibilityRole="radio"
            accessibilityLabel={label}
            accessibilityState={{ selected }}
            // A segment is lower than a touch target, so the touch area reaches past it.
            hitSlop={{ top: 7, bottom: 7 }}
            onPress={() => {
              if (selected) {
                return;
              }

              void Haptics.selectionAsync();
              setTheme(value);
            }}
            className={`h-[30px] w-9 items-center justify-center rounded-lg ${selected ? "bg-popover dark:bg-muted" : ""}`}
            style={selected && { boxShadow: "0 1px 2px rgba(0, 0, 0, 0.08)" }}
          >
            <Icon size={16} color={selected ? foreground : mutedForeground} />
          </Pressable>
        );
      })}
    </View>
  );
}
