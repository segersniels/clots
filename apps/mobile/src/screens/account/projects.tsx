import { projectServers, serverNameOf } from "@clots/client-runtime";
import { useRouter } from "expo-router";
import { ChevronRight } from "lucide-react-native";
import { View } from "react-native";

import { SheetRow, SheetRowLabel, SheetRows, SheetRowValue } from "@/components/ui/sheet";
import { useCssVariable } from "@/hooks/use-css-variable";
import { useStore } from "@/hooks/use-store";
import type { Server } from "@/utils/server";

import { PreferencesPage } from "./page-header";

/**
 * Lists the projects in the order of the bot list, each with the servers that have it. A tap opens
 * the folders of the project. Personal has no folder, so it is not in the list.
 */
export function Projects({ server: { client } }: { server: Server }) {
  const router = useRouter();
  const projects = useStore(client.projects);
  const list = useStore(client.list);
  const mutedForeground = useCssVariable("--muted-foreground");

  return (
    <PreferencesPage title="Projects">
      <SheetRows>
        {projects.map((project) => (
          <SheetRow
            key={project.id}
            onPress={() =>
              router.push({
                pathname: "/preferences/projects/[projectId]",
                params: { projectId: project.id },
              })
            }
          >
            <SheetRowLabel>{project.name}</SheetRowLabel>
            <SheetRowValue>
              {projectServers(project)
                .map((key) => serverNameOf(list, key, false))
                .join(", ")}
            </SheetRowValue>
            <View className="-mr-1">
              <ChevronRight size={18} color={mutedForeground} />
            </View>
          </SheetRow>
        ))}
      </SheetRows>
    </PreferencesPage>
  );
}
