import type { Account } from "@clots/contracts";
import { View } from "react-native";
import Svg, { Circle } from "react-native-svg";

import { useCssVariable } from "@/hooks/use-css-variable";

import { highestOf, LEVEL_COLOR, levelOf } from "./usage";
import { Text } from "@/components/ui/text";

const RADIUS = 14.5;
const LENGTH = 2 * Math.PI * RADIUS;

/** Takes the initials of a name ("Ada Lovelace" gives "AL"), or the first letter of the email without a name. */
const initialsOf = (account: Account | undefined) => {
  const words = account?.name?.split(/\s+/) ?? [];

  if (words.length > 1) {
    return `${words[0]!.charAt(0)}${words.at(-1)!.charAt(0)}`;
  }

  return (words[0] ?? account?.email ?? "").charAt(0);
};

/**
 * A circle with the account's initials, ringed by the use of the limit that is closest to its end,
 * as the web client has it on its account menu.
 */
export function UsageGauge({ account }: { account: Account | undefined }) {
  const mutedForeground = useCssVariable("--muted-foreground");
  const highest = highestOf(account?.usage ?? []);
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
