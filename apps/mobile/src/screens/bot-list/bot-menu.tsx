import { PERSONAL, unreadInFamily, type ClotsClient } from "@clots/client-runtime";
import type { BotSummary } from "@clots/contracts";
import * as Haptics from "expo-haptics";
import { cloneElement, type ReactElement } from "react";
import type { ViewStyle } from "react-native";

import { MOVE_TO_SYMBOL } from "@/components/ui/menu-symbols";
import { NativeMenu } from "@/components/ui/native-menu";
import { useDeleteBot } from "@/hooks/use-delete-bot";
import { useStore } from "@/hooks/use-store";
import { server } from "@/utils/server";

import { isSwipeActive } from "./swipe-row";

/** Marks the ids of the "Move to" choices, so one handler serves every project. */
const MOVE = "move:";

/** Checks whether the operator can mute a bot. A clone follows its bot, and an older server cannot mute. */
export const canMute = (bot: BotSummary) => bot.clonedFrom === null && bot.muted !== undefined;

/** Keeps the menu closed when the long press comes from a finger that swipes the row. */
function LongPressGate({
  onLongPress,
  children,
}: {
  onLongPress?: () => void;
  children: ReactElement<{ onLongPress?: () => void }>;
}) {
  return cloneElement(children, {
    onLongPress: () => {
      if (!isSwipeActive()) {
        onLongPress?.();
      }
    },
  });
}

type BotMenuProps = {
  bot: BotSummary;
  children: ReactElement<{ onLongPress?: () => void }>;
  style?: ViewStyle;
  /** Tells the row or the tile that the menu opens or closes, so it stays marked while the menu shows. */
  onOpenChange?: (open: boolean) => void;
};

/** Opens the actions of a bot from a long press on its row or tile, as the right click does in the web client. */
export function BotMenu(props: BotMenuProps) {
  const current = useStore(server);

  // The list shows only with a server. The check keeps the menu free of a client that can be absent.
  if (current === null) {
    return props.children;
  }

  return <ServerBotMenu client={current.client} {...props} />;
}

function ServerBotMenu({
  client,
  bot,
  children,
  style,
  onOpenChange,
}: BotMenuProps & { client: ClotsClient }) {
  const projects = useStore(client.projects);
  const bots = useStore(client.bots);
  // A parent bot marks its clones read with it, because the list shows the clones under the parent.
  const unreadFamily = unreadInFamily(bots, bot.id);
  const hasUnreadClone = unreadFamily.some((other) => other.id !== bot.id);
  const confirmDelete = useDeleteBot(client, bot);
  const place = bot.projectId ?? PERSONAL;

  const places = [
    ...projects.map((project) => ({ id: project.id as string, title: project.name })),
    { id: PERSONAL, title: "Personal" },
  ];

  const actions: Record<string, () => void> = {
    unread: () => {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      void client.setBotUnread(bot.id, !bot.unread);
    },
    "mark-all-read": () => {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      for (const other of unreadFamily) {
        void client.setBotUnread(other.id, false);
      }
    },
    pin: () => {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      void client.setBotPinned(bot.id, !bot.pinned);
    },
    mute: () => {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      void client.setBotMuted(bot.id, !bot.muted);
    },
    duplicate: () => void client.duplicateBot(bot.id),
    delete: confirmDelete,
  };

  const press = (id: string) => {
    if (id.startsWith(MOVE)) {
      const target = id.slice(MOVE.length);
      void client.setBotProject(bot.id, target === PERSONAL ? null : target);

      return;
    }

    actions[id]?.();
  };

  return (
    <NativeMenu
      shouldOpenOnLongPress
      style={style}
      onOpenMenu={() => onOpenChange?.(true)}
      onCloseMenu={() => onOpenChange?.(false)}
      actions={[
        {
          id: "state",
          title: "",
          displayInline: true,
          subactions: [
            {
              id: "unread",
              title: bot.unread ? "Mark as read" : "Mark as unread",
              image: bot.unread ? "bell" : "bell.badge",
            },
            ...(hasUnreadClone
              ? [
                  {
                    id: "mark-all-read",
                    title: "Mark all as read",
                    image: "checkmark.circle" as const,
                  },
                ]
              : []),
            {
              id: "pin",
              title: bot.pinned ? "Unpin" : "Pin",
              image: bot.pinned ? "pin.slash" : "pin",
            },
            ...(canMute(bot)
              ? [
                  {
                    id: "mute",
                    title: bot.muted ? "Unmute" : "Mute",
                    image: bot.muted
                      ? ("bell.and.waves.left.and.right" as const)
                      : ("bell.slash" as const),
                  },
                ]
              : []),
            // A clone stays in the project of its bot.
            ...(bot.clonedFrom === null
              ? [
                  {
                    id: "move",
                    title: "Move to",
                    image: MOVE_TO_SYMBOL,
                    attributes: { disabled: projects.length === 0 },
                    subactions: places.map(({ id, title }) => ({
                      id: `${MOVE}${id}`,
                      title,
                      state: id === place ? ("on" as const) : ("off" as const),
                    })),
                  },
                ]
              : []),
          ],
        },
        {
          id: "copy",
          title: "",
          displayInline: true,
          subactions: [{ id: "duplicate", title: "Duplicate", image: "person.badge.plus" }],
        },
        {
          id: "delete",
          title: "Delete",
          image: "person.fill.xmark",
          attributes: { destructive: true },
        },
      ]}
      onPressAction={(event) => press(event.nativeEvent.event)}
    >
      <LongPressGate>{children}</LongPressGate>
    </NativeMenu>
  );
}
