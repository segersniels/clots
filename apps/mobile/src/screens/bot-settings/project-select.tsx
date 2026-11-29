import type { ClotsClient } from "@clots/client-runtime";
import type { BotSummary } from "@clots/contracts";
import { View } from "react-native";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useStore } from "@/hooks/use-store";

import { PANE_ROW, PANE_ROW_LABEL } from "./pane";
import { Text } from "@/components/ui/text";

/** The picker value for a bot without a project. */
const PERSONAL = "personal";

/** Moves a bot to a project or to Personal. It shows only the name of the project, without the path. */
export function ProjectSelect({ client, bot }: { client: ClotsClient; bot: BotSummary }) {
  const projects = useStore(client.projects);

  return (
    <View className={PANE_ROW}>
      <Text className={PANE_ROW_LABEL}>Works in</Text>
      <Select
        value={bot.projectId ?? PERSONAL}
        onValueChange={(value) =>
          void client.setBotProject(bot.id, value === PERSONAL ? null : value)
        }
        disabled={projects.length === 0}
      >
        <SelectTrigger accessibilityLabel="Works in">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={PERSONAL}>Personal</SelectItem>
          {projects.map((project) => (
            <SelectItem key={project.id} value={project.id}>
              {project.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </View>
  );
}
