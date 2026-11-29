import { describeProjectDelete, type ClotsClient } from "@clots/client-runtime";
import type { Project } from "@clots/contracts";
import { useRouter } from "expo-router";
import type { ReactElement } from "react";
import { Alert } from "react-native";

import { NativeMenu } from "@/components/ui/native-menu";

/**
 * Opens the actions of a project from a long press on its header, as the right click does in the
 * web client: a new bot in the project, a new name, and the delete.
 */
export function ProjectMenu({
  client,
  project,
  botCount,
  onRename,
  children,
}: {
  client: ClotsClient;
  project: Project;
  botCount: number;
  onRename: () => void;
  children: ReactElement<{ onLongPress?: () => void }>;
}) {
  const router = useRouter();

  const confirmDelete = () =>
    Alert.alert(`Delete ${project.name}?`, describeProjectDelete(project, botCount), [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => void client.deleteProject(project.id),
      },
    ]);

  const actions: Record<string, () => void> = {
    "new-bot": () => router.push({ pathname: "/new-bot", params: { projectId: project.id } }),
    rename: onRename,
    delete: confirmDelete,
  };

  return (
    <NativeMenu
      shouldOpenOnLongPress
      actions={[
        {
          id: "edit",
          title: "",
          displayInline: true,
          subactions: [
            { id: "new-bot", title: "New bot", image: "person.badge.plus" },
            { id: "rename", title: "Rename", image: "pencil" },
          ],
        },
        {
          id: "delete",
          title: "Delete",
          image: "folder.badge.minus",
          attributes: { destructive: true },
        },
      ]}
      onPressAction={(event) => actions[event.nativeEvent.event]?.()}
    >
      {children}
    </NativeMenu>
  );
}
