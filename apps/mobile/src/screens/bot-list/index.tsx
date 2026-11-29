import { botRows, groupBots, groupOrder, PERSONAL, PINNED } from "@clots/client-runtime";
import { Pressable, ScrollView } from "react-native";

import { useStore } from "@/hooks/use-store";
import type { Server } from "@/utils/server";

import { closeSwipedRow } from "./swipe-row";

import { BotGroup } from "./groups";
import { PinnedBots } from "./pinned-bots";
import { Text } from "@/components/ui/text";

/** Lists the bots of the server as the sidebar of the web client does: the pinned bots, then each project and Personal. */
export function BotList({ server: { client } }: { server: Server }) {
  const bots = useStore(client.bots);
  const projects = useStore(client.projects);
  const personalIndex = useStore(client.personalIndex);
  const connection = useStore(client.connection);
  const groups = groupBots(bots, projects);
  const rowsOf = (group: string) => botRows(bots, groups[group] ?? []);
  const pinned = rowsOf(PINNED).map((row) => row.bot);

  return (
    <ScrollView
      onScrollBeginDrag={closeSwipedRow}
      contentInsetAdjustmentBehavior="automatic"
      className="bg-background"
      contentContainerClassName="grow"
    >
      {/* A press on the empty part of the list closes a row that is swiped open, and does nothing else. */}
      <Pressable
        accessible={false}
        android_disableSound
        onPress={closeSwipedRow}
        className="grow gap-3 px-2 py-3"
      >
        {connection !== "connected" && (
          <Text className="px-2.5 text-sm text-muted-foreground">Connecting…</Text>
        )}
        {pinned.length > 0 && <PinnedBots bots={pinned} />}
        {groupOrder(projects, personalIndex).map((group) => (
          <BotGroup
            key={group}
            client={client}
            group={group}
            project={projects.find((project) => project.id === group)}
            name={projects.find((project) => project.id === group)?.name ?? "Personal"}
            botCount={bots.filter((bot) => bot.projectId === group).length}
            rows={rowsOf(group)}
            empty={group === PERSONAL ? "No bots yet" : "No bots in this project"}
          />
        ))}
      </Pressable>
    </ScrollView>
  );
}
