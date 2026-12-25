import type { BotSummary } from "@clots/contracts";
import { useRouter } from "expo-router";
import { Pressable } from "react-native";

import { Text } from "@/components/ui/text";
import { useCssVariable } from "@/hooks/use-css-variable";
import { translucent } from "@/utils/translucent";

/** What the instructions of a bot show while they are empty. */
export const INSTRUCTIONS_PLACEHOLDER = "What this bot does and how it behaves";

/** The most lines of the preview, so the skills and the routines stay near. */
const PREVIEW_LINES = 6;

/** Shows the start of the instructions of a bot. A press opens the editor, which is a sheet of its own. */
export function InstructionsPreview({ bot }: { bot: BotSummary }) {
  const router = useRouter();
  const muted = useCssVariable("--muted");
  const instructions = bot.instructions.trim();

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint="Opens the editor"
      onPress={() =>
        router.push({ pathname: "/bots/[botId]/instructions", params: { botId: bot.id } })
      }
      className="min-h-11 rounded-xl px-3.5 py-3 active:opacity-70"
      style={{ backgroundColor: translucent(muted, 0.6) }}
    >
      <Text
        numberOfLines={PREVIEW_LINES}
        className={`text-[15px] leading-[22px] ${instructions === "" ? "text-muted-foreground" : "text-foreground"}`}
      >
        {instructions || INSTRUCTIONS_PLACEHOLDER}
      </Text>
    </Pressable>
  );
}
