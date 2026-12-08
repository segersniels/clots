import {
  describeMergeRename,
  describeOfflineRename,
  describeProjectDelete,
  joinNames,
  offlineProjectServers,
  projectLocations,
  projectServers,
  serverNameOf,
  unreadInProject,
  type AppServer,
  type ProjectGroup,
  type Servers,
} from "@clots/client-runtime";
import type { MenuAction } from "@expo/ui/community/menu";
import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import type { ReactElement } from "react";
import { Alert } from "react-native";

import { NativeMenu } from "@/components/ui/native-menu";
import { useStore } from "@/hooks/use-store";

/**
 * Renames a group on its servers, after an alert when that is not plain: a server of the group is
 * offline, so its project keeps the old name, or the new name merges it with a project on a linked server.
 */
export function renameWithConfirm(
  client: Servers,
  project: ProjectGroup | undefined,
  list: ReadonlyArray<AppServer>,
) {
  return (name: string) => {
    if (project === undefined) {
      return;
    }

    const rename = () => void client.renameProject(project.id, name);
    const offline = offlineProjectServers(project, list);
    const cancel = { text: "Cancel", style: "cancel" } as const;

    if (offline.length > 0) {
      const { title, description } = describeOfflineRename(project, list, offline);
      Alert.alert(title, description, [cancel, { text: "Rename", onPress: rename }]);

      return;
    }

    const joining = client.mergesWith(project.id, name).map((member) => member.server);

    if (joining.length > 0) {
      const { title, description } = describeMergeRename(project, name, list, joining);
      Alert.alert(title, description, [cancel, { text: "Rename", onPress: rename }]);

      return;
    }

    rename();
  };
}

/**
 * Opens the actions of a project from a long press on its header, as the right click does in the
 * web client: a new bot in the project, a new name, a read mark for its unread bots, and the delete.
 */
export function ProjectMenu({
  client,
  project,
  botCount,
  onRename,
  children,
}: {
  client: Servers;
  project: ProjectGroup;
  botCount: number;
  onRename: () => void;
  children: ReactElement<{ onLongPress?: () => void }>;
}) {
  const router = useRouter();
  const list = useStore(client.list);
  const bots = useStore(client.bots);
  const members = projectServers(project);
  const unreadBots = unreadInProject(bots, project.id);

  /** Asks before a delete. Without `servers`, the project goes from each of its servers. */
  const confirmDelete = (servers?: ReadonlyArray<string>) => {
    const from =
      servers === undefined
        ? ""
        : ` from ${joinNames(servers.map((key) => serverNameOf(list, key)))}`;

    Alert.alert(`Delete ${project.name}${from}?`, describeProjectDelete(project, botCount), [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => void client.deleteProject(project.id, servers),
      },
    ]);
  };

  const actions: Record<string, () => void> = {
    "new-bot": () => router.push({ pathname: "/new-bot", params: { projectId: project.id } }),
    folders: () =>
      router.push({
        pathname: "/preferences/projects/[projectId]",
        params: { projectId: project.id },
      }),
    rename: onRename,
    "mark-all-read": () => {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      for (const bot of unreadBots) {
        void client.setBotUnread(bot.id, false);
      }
    },
    delete: () => confirmDelete(),
    ...Object.fromEntries(members.map((key) => [`delete:${key}`, () => confirmDelete([key])])),
  };

  /**
   * A project on several servers deletes from one server or from all of them. Those choices are a
   * submenu, because an alert of Android shows no more than three buttons.
   */
  const deleteAction: MenuAction =
    members.length > 1
      ? {
          id: "delete-from",
          title: "Delete",
          image: "folder.badge.minus",
          attributes: { destructive: true },
          subactions: [
            ...members.map((key) => ({
              id: `delete:${key}`,
              title: `From ${serverNameOf(list, key)}`,
              attributes: { destructive: true },
            })),
            { id: "delete", title: "From all servers", attributes: { destructive: true } },
          ],
        }
      : {
          id: "delete",
          title: "Delete",
          image: "folder.badge.minus",
          attributes: { destructive: true },
        };

  /**
   * A phone has no hover, so the menu lists what the web client shows on hover. The rows only
   * inform, so they are disabled.
   */
  const locationsAction: MenuAction = {
    id: "locations",
    title: "",
    displayInline: true,
    subactions: projectLocations(project, list).map((location, index) => ({
      id: `location:${index}`,
      title: `${location.server} · ${location.directory ?? "No folder"}`,
      attributes: { disabled: true },
    })),
  };

  return (
    <NativeMenu
      shouldOpenOnLongPress
      actions={[
        locationsAction,
        {
          id: "edit",
          title: "",
          displayInline: true,
          subactions: [
            { id: "new-bot", title: "New bot", image: "person.badge.plus" },
            { id: "folders", title: "Folders…", image: "folder" },
            { id: "rename", title: "Rename", image: "pencil" },
            ...(unreadBots.length > 0
              ? [
                  {
                    id: "mark-all-read",
                    title: "Mark all as read",
                    image: "checkmark.circle" as const,
                  },
                ]
              : []),
          ],
        },
        deleteAction,
      ]}
      onPressAction={(event) => actions[event.nativeEvent.event]?.()}
    >
      {children}
    </NativeMenu>
  );
}
