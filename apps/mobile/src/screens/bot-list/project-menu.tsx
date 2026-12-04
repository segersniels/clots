import {
  describeProjectDelete,
  projectLocations,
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

/** Gives a server's name, or its address while it has none. */
const nameOf = (list: ReadonlyArray<AppServer>, key: string) =>
  list.find((server) => server.key === key)?.name ?? key;

/** Joins names as a sentence does: "a", "a and b", "a, b and c". */
const joinNames = (names: ReadonlyArray<string>) =>
  names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

/** Lists the servers of a group, without duplicates. */
const serversOf = (project: ProjectGroup) => [
  ...new Set(project.members.map((member) => member.server)),
];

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
    const members = serversOf(project);
    const offline = members.filter(
      (key) => list.find((server) => server.key === key)?.state !== "connected",
    );
    const online = members.filter((key) => !offline.includes(key));
    const cancel = { text: "Cancel", style: "cancel" } as const;

    if (offline.length > 0) {
      Alert.alert(
        `Rename ${project.name} on ${joinNames(online.map((key) => nameOf(list, key)))} only?`,
        `${joinNames(offline.map((key) => nameOf(list, key)))} is offline. Its ${project.name} keeps the old name until you rename it there.`,
        [cancel, { text: "Rename", onPress: rename }],
      );

      return;
    }

    const joining = [
      ...new Set(client.mergesWith(project.id, name).map((member) => member.server)),
    ];

    if (joining.length > 0) {
      const linked = joinNames(
        [...new Set([...joining, ...members])].map((key) => nameOf(list, key)),
      );
      Alert.alert(
        `Rename ${project.name} to ${name}?`,
        `${linked} are linked, so this project merges with ${name} on ${joinNames(joining.map((key) => nameOf(list, key)))}. Each bot stays on its own server.`,
        [cancel, { text: "Rename", onPress: rename }],
      );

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
  const members = serversOf(project);
  const unreadBots = bots.filter((bot) => bot.projectId === project.id && bot.unread);

  /** Asks before a delete. Without `servers`, the project goes from each of its servers. */
  const confirmDelete = (servers?: ReadonlyArray<string>) => {
    const from =
      servers === undefined ? "" : ` from ${joinNames(servers.map((key) => nameOf(list, key)))}`;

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
              title: `From ${nameOf(list, key)}`,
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
      title: `${location.server} · ${location.directory ?? "No directory"}`,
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
