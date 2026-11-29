import type { BotSummary } from "@clots/contracts";
import { Link, type Href } from "expo-router";
import { ChevronRight } from "lucide-react-native";
import { Pressable, ScrollView, View } from "react-native";

import { useCssVariable } from "@/hooks/use-css-variable";
import { useStore } from "@/hooks/use-store";
import type { Server } from "@/utils/server";

import { BotIdentity } from "./bot-identity";
import { DeleteBot } from "./delete-bot";
import { ModelSelect } from "./model-select";
import {
  PANE_DIVIDER,
  PANE_PAGE,
  PANE_ROW,
  PANE_ROW_LABEL,
  PANE_ROW_VALUE,
  PANE_ROWS,
} from "./pane";
import { ProjectSelect } from "./project-select";
import { Text } from "@/components/ui/text";

/** A row that opens a page of the bot, with what that page holds at its end. */
function PageRow({ label, value, href }: { label: string; value: string; href: Href }) {
  const mutedForeground = useCssVariable("--muted-foreground");

  return (
    <Link href={href} asChild>
      <Pressable className={`${PANE_ROW} active:bg-accent`}>
        <Text className={PANE_ROW_LABEL}>{label}</Text>
        <View className="shrink flex-row items-center gap-1.5">
          <Text numberOfLines={1} className={PANE_ROW_VALUE}>
            {value}
          </Text>
          <ChevronRight size={16} color={mutedForeground} />
        </View>
      </Pressable>
    </Link>
  );
}

/** Shows the settings of one bot as a grouped list: who it is, what it knows, and where it works. */
export function BotSettings({ server: { client }, bot }: { server: Server; bot: BotSummary }) {
  const schedules = useStore(client.schedules(bot.id));
  const skills = useStore(client.botSkills(bot.id));
  const params = { botId: bot.id };
  const firstLine = bot.instructions.trim().split("\n")[0] ?? "";

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="interactive"
      className={PANE_PAGE}
      contentContainerClassName="gap-5 px-4 pt-2 pb-10"
    >
      <BotIdentity key={bot.id} client={client} bot={bot} />

      <View className={PANE_ROWS}>
        <PageRow
          label="Instructions"
          value={firstLine}
          href={{ pathname: "/bots/[botId]/instructions", params }}
        />
      </View>

      <View className={PANE_ROWS}>
        <ModelSelect client={client} bot={bot} />
        <View className={PANE_DIVIDER} />
        <ProjectSelect client={client} bot={bot} />
      </View>

      <View className={PANE_ROWS}>
        <PageRow
          label="Routines"
          value={String(schedules.length)}
          href={{ pathname: "/bots/[botId]/routines", params }}
        />
        <View className={PANE_DIVIDER} />
        <PageRow
          label="Skills"
          // The count is empty while the skills are on their way.
          value={skills === null ? "" : String(skills.length)}
          href={{ pathname: "/bots/[botId]/skills", params }}
        />
      </View>

      <DeleteBot client={client} bot={bot} />
    </ScrollView>
  );
}
