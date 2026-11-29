import Svg, { Path } from "react-native-svg";

import { useCssVariable } from "@/hooks/use-css-variable";

/** Draws the chevron of a group header. It points down for an open group and right for a closed one. */
export function Chevron({ open }: { open: boolean }) {
  const color = useCssVariable("--muted-foreground");

  return (
    <Svg
      width={14}
      height={14}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ transform: [{ rotate: open ? "0deg" : "-90deg" }] }}
    >
      <Path d="m6 9 6 6 6-6" />
    </Svg>
  );
}
