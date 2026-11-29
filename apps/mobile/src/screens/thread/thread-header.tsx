import { moodOf } from "@clots/client-runtime";
import type { BotSummary } from "@clots/contracts";
import { Link, useRouter } from "expo-router";
import { Ellipsis } from "lucide-react-native";
import { Pressable, View } from "react-native";

import { Character } from "@/components/character";
import { NativeMenu } from "@/components/ui/native-menu";
import { useCssVariable } from "@/hooks/use-css-variable";
import { useStore } from "@/hooks/use-store";
import type { Server } from "@/utils/server";
import { Text } from "@/components/ui/text";

/**
 * Shows who the thread is with: the character, the name, and what the bot does now or where it
 * works. A press opens the settings of the bot.
 */
export function ThreadTitle({ server: { client }, bot }: { server: Server; bot: BotSummary }) {
  const projects = useStore(client.projects);
  const projectName = projects.find((project) => project.id === bot.projectId)?.name;
  const subtitle = bot.status === "idle" ? projectName : bot.statusLine;

  return (
    <Link href={{ pathname: "/bots/[botId]/settings", params: { botId: bot.id } }} asChild>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${bot.name}, settings`}
        className="flex-row items-center gap-2.5"
      >
        <Character shape={bot.shape} color={bot.color} mood={moodOf(bot)} size={28} />
        <View className="shrink">
          <Text numberOfLines={1} className="text-[17px] font-semibold text-foreground">
            {bot.name}
          </Text>
          {subtitle !== undefined && subtitle !== "" && (
            <Text numberOfLines={1} className="text-xs text-muted-foreground">
              {subtitle}
            </Text>
          )}
        </View>
      </Pressable>
    </Link>
  );
}

/** Opens the menu of the thread: the pages of the bot. */
export function ThreadMenu({ bot }: { bot: BotSummary }) {
  const router = useRouter();
  const foreground = useCssVariable("--foreground");
  const params = { botId: bot.id };

  const actions: Record<string, () => void> = {
    browser: () => router.push({ pathname: "/bots/[botId]/browser", params }),
    routines: () => router.push({ pathname: "/bots/[botId]/routines", params }),
    skills: () => router.push({ pathname: "/bots/[botId]/skills", params }),
    settings: () => router.push({ pathname: "/bots/[botId]/settings", params }),
  };

  return (
    <NativeMenu
      actions={[
        { id: "browser", title: "Browser" },
        { id: "routines", title: "Routines" },
        { id: "skills", title: "Skills" },
        { id: "settings", title: "Settings" },
      ]}
      onPressAction={(event) => actions[event.nativeEvent.event]?.()}
    >
      <View accessibilityRole="button" accessibilityLabel="More" hitSlop={11}>
        <Ellipsis size={22} color={foreground} />
      </View>
    </NativeMenu>
  );
}
