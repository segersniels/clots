import { highestOf, initialsOf, levelOf } from "@clots/client-runtime";
import type { Account } from "@clots/contracts";
import { View } from "react-native";
import Svg, { Circle } from "react-native-svg";

import { useCssVariable } from "@/hooks/use-css-variable";

import { LEVEL_COLOR } from "./usage";
import { Text } from "@/components/ui/text";

const RADIUS = 14.5;
const LENGTH = 2 * Math.PI * RADIUS;

/**
 * A circle with the account's initials, ringed by the use of the limit that is closest to its end,
 * as the web client has it on its account menu.
 */
export function UsageGauge({ account }: { account: Account | undefined }) {
  const mutedForeground = useCssVariable("--muted-foreground");
  const highest = highestOf(account?.usage);
  const percent = Math.min(100, highest?.percent ?? 0);

  return (
    <View className="size-8">
      <Svg viewBox="0 0 32 32" width={32} height={32} style={{ position: "absolute" }}>
        <Circle
          cx={16}
          cy={16}
          r={RADIUS}
          fill="none"
          strokeWidth={3}
          stroke={mutedForeground}
          strokeOpacity={0.22}
        />
        {percent > 0 && (
          <Circle
            cx={16}
            cy={16}
            r={RADIUS}
            fill="none"
            strokeWidth={3}
            strokeLinecap="round"
            // The arc starts at the top. A turn of the whole picture cuts its edge on Android.
            transform="rotate(-90 16 16)"
            strokeDasharray={LENGTH}
            strokeDashoffset={LENGTH * (1 - percent / 100)}
            stroke={LEVEL_COLOR[levelOf(highest)] ?? mutedForeground}
          />
        )}
      </Svg>
      <View className="absolute inset-1 items-center justify-center rounded-full bg-muted">
        {/* The circle does not grow with the text size, so the initials keep their size. */}
        <Text maxFontSizeMultiplier={1} className="text-[10.5px] font-semibold text-foreground">
          {initialsOf(account)}
        </Text>
      </View>
    </View>
  );
}
