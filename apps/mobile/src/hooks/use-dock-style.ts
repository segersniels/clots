import { useCssVariable } from "@/hooks/use-css-variable";
import { translucent } from "@/utils/translucent";

/** Styles a surface that floats over the thread: the message field, and what the bot asks above it. */
export const DOCK_SURFACE = "rounded-[20px] bg-popover";

/**
 * Gives a floating surface its hairline and its shadow. The line is the text color at 10%: the
 * token is a hex color, so two more digits make it that light.
 */
export function useDockStyle() {
  const foreground = useCssVariable("--foreground");

  return {
    borderWidth: 1,
    borderColor: translucent(foreground, 0.1),
    boxShadow: "0 4px 6px -1px rgba(0, 0, 0, 0.1), 0 2px 4px -2px rgba(0, 0, 0, 0.1)",
  };
}
