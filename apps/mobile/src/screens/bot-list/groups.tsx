import "expo-sqlite/localStorage/install";

import { needsOperator, type BotRow as Row } from "@clots/client-runtime";
import { useState, type ReactNode } from "react";
import { Pressable, View } from "react-native";

import { Chevron } from "@/components/chevron";

import { BOT_ROWS, BotRow, CloneGroup } from "./bot-row";
import { SwipeDismissLayer } from "./swipe-row";
import { Text } from "@/components/ui/text";

const groupClosedKey = (group: string) => `clots.groupClosed.${group}`;

/**
 * Keeps whether a bot group is open across restarts. The storage holds the closed groups, so a
 * new group starts open.
 */
function useGroupOpen(group: string) {
  const key = groupClosedKey(group);
  const [open, setOpen] = useState(() => localStorage.getItem(key) !== "true");

  const toggle = () => {
    setOpen(!open);
    localStorage.setItem(key, String(open));
  };

  return [open, toggle] as const;
}

/** The header of a bot group. It opens and closes the group's list. */
function GroupToggle({
  name,
  open,
  onToggle,
  rows,
}: {
  name: string;
  open: boolean;
  onToggle: () => void;
  rows: ReadonlyArray<Row>;
}) {
  // A closed group hides the dots of its bots, so the header shows one for them.
  const dotShown =
    !open && rows.some((row) => needsOperator(row.bot) || row.clones.some(needsOperator));

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      onPress={onToggle}
      hitSlop={8}
      className="h-7 flex-row items-center gap-1.5 px-2.5"
    >
      <Chevron open={open} />
      <Text numberOfLines={1} className="flex-1 text-sm text-muted-foreground">
        {name}
      </Text>
      {dotShown && <View className="size-2 rounded-full bg-attention" />}
      <SwipeDismissLayer />
    </Pressable>
  );
}

/** Shows one group, a project or Personal, as a header that opens and closes the list of its bots. */
export function BotGroup({
  group,
  name,
  rows,
  empty,
}: {
  group: string;
  name: string;
  rows: ReadonlyArray<Row>;
  empty: ReactNode;
}) {
  const [open, toggleOpen] = useGroupOpen(group);

  return (
    <View>
      <GroupToggle name={name} open={open} onToggle={toggleOpen} rows={rows} />
      {open && (
        <View className={BOT_ROWS}>
          {rows.map(({ bot, clones }) => (
            <View key={bot.id}>
              <BotRow bot={bot} />
              {clones.length > 0 && <CloneGroup clones={clones} />}
            </View>
          ))}
          {rows.length === 0 && (
            <Text className="px-2.5 text-sm text-muted-foreground">{empty}</Text>
          )}
        </View>
      )}
    </View>
  );
}
