import "expo-sqlite/localStorage/install";

import {
  groupClosedKey,
  needsOperator,
  projectServerLabel,
  type BotRow as Row,
  type ProjectGroup,
  type Servers,
} from "@clots/client-runtime";
import type { BotSummary } from "@clots/contracts";
import { useRef, useState, type ComponentRef, type ReactNode } from "react";
import { Pressable, View } from "react-native";

import { Chevron } from "@/components/chevron";
import { Spinner } from "@/components/ui/spinner";

import { useCssVariable } from "@/hooks/use-css-variable";
import { useMountEffect } from "@/hooks/use-mount-effect";
import { useStore } from "@/hooks/use-store";

import { BOT_ROWS, BotRow, CloneGroup } from "./bot-row";
import { ProjectMenu, renameWithConfirm } from "./project-menu";
import { SwipeDismissLayer } from "./swipe-row";
import { Text, TextInput } from "@/components/ui/text";

/**
 * Keeps whether a bot group is open across restarts. The storage holds whether each group is
 * closed, so a new group starts open, or closed when `closedByDefault` says so.
 */
function useGroupOpen(group: string, closedByDefault: boolean) {
  const key = groupClosedKey(group);
  const [open, setOpen] = useState(() => {
    const stored = localStorage.getItem(key);

    return stored === null ? !closedByDefault : stored !== "true";
  });

  const toggle = () => {
    setOpen(!open);
    localStorage.setItem(key, String(open));
  };

  return [open, toggle] as const;
}

/**
 * Takes the new name of a project in a field in the place of its header. The text of the field
 * stands where the name stood: the field starts where the chevron was. It saves when the operator
 * is done, and an empty name changes nothing.
 */
function RenameField({
  name,
  onSave,
  onDone,
}: {
  name: string;
  onSave: (name: string) => void;
  onDone: () => void;
}) {
  const [text, setText] = useState(name);
  const attention = useCssVariable("--attention");
  const field = useRef<ComponentRef<typeof TextInput>>(null);

  // The menu of Android still closes when the field shows, and a focus at once brings no keyboard.
  useMountEffect(() => {
    const timer = setTimeout(() => field.current?.focus(), 150);

    return () => clearTimeout(timer);
  });

  return (
    // The field is higher than the header, and it lies over the edges of the row so no row moves.
    <View className="h-7 justify-center">
      <TextInput
        ref={field}
        value={text}
        onChangeText={setText}
        // The field leaves on a blur, which also follows the submit.
        onBlur={() => {
          const trimmed = text.trim();
          if (trimmed !== "" && trimmed !== name) {
            onSave(trimmed);
          }

          onDone();
        }}
        accessibilityLabel="Project name"
        selectTextOnFocus
        returnKeyType="done"
        selectionColor={attention}
        cursorColor={attention}
        className="h-8 rounded-lg bg-muted text-sm text-foreground"
        // Android ignores the padding classes on a text field, so the padding is a style.
        style={{ paddingVertical: 0, paddingHorizontal: 10, marginLeft: 20, marginRight: 10 }}
      />
    </View>
  );
}

/** The header of a bot group. It opens and closes the group's list. A long press reaches the menu around it. */
function GroupToggle({
  name,
  open,
  onToggle,
  rows,
  onLongPress,
  suffix,
}: {
  name: string;
  open: boolean;
  onToggle: () => void;
  rows: ReadonlyArray<Row>;
  onLongPress?: () => void;
  /** Marks a group that more than one server holds, or the group of an unlinked server with a name that another group has too. */
  suffix?: ReactNode;
}) {
  // A closed group hides the dots and spinners of its bots, so the header shows one for them. The dot wins, as on a bot row.
  const dotShown =
    !open && rows.some((row) => needsOperator(row.bot) || row.clones.some(needsOperator));
  const spinnerShown =
    !open &&
    !dotShown &&
    rows.some((row) => [row.bot, ...row.clones].some((bot) => bot.status === "working"));

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      onPress={onToggle}
      {...(onLongPress === undefined ? {} : { onLongPress })}
      hitSlop={8}
      className="h-7 flex-row items-center gap-1.5 px-2.5"
    >
      <Chevron open={open} />
      <View className="flex-1 flex-row items-center gap-1.5">
        <Text numberOfLines={1} className="shrink text-sm text-muted-foreground">
          {name}
        </Text>
        {suffix}
      </View>
      {dotShown && <View className="size-2 rounded-full bg-attention" />}
      {spinnerShown && <Spinner />}
      <SwipeDismissLayer />
    </Pressable>
  );
}

/** Shows one group, a project or Personal, as a header that opens and closes the list of its bots. */
export function BotGroup({
  client,
  group,
  project,
  name,
  botCount,
  rows,
  empty,
  closedByDefault = false,
  projectOf,
}: {
  client: Servers;
  group: string;
  /** The project of the group. Personal has none, and so it has no menu. */
  project: ProjectGroup | undefined;
  name: string;
  /** The bots of the project, with its pinned bots and its clones, which the group does not list as rows. */
  botCount: number;
  rows: ReadonlyArray<Row>;
  empty: ReactNode;
  closedByDefault?: boolean;
  /** Names the project of a bot in front of its status line, for a group that mixes projects. */
  projectOf?: (bot: BotSummary) => string;
}) {
  const [open, toggleOpen] = useGroupOpen(group, closedByDefault);
  const [renaming, setRenaming] = useState(false);
  const list = useStore(client.list);
  const serverLabel = project === undefined ? null : projectServerLabel(project, list);
  const suffix =
    serverLabel === null ? null : (
      <Text className="text-sm text-muted-foreground opacity-55">{serverLabel}</Text>
    );

  const rename = renameWithConfirm(client, project, list);
  const toggle = (
    <GroupToggle name={name} open={open} onToggle={toggleOpen} rows={rows} suffix={suffix} />
  );

  return (
    <View>
      {project !== undefined && renaming && (
        <RenameField name={project.name} onSave={rename} onDone={() => setRenaming(false)} />
      )}
      {project !== undefined && !renaming && (
        <ProjectMenu
          client={client}
          project={project}
          botCount={botCount}
          onRename={() => setRenaming(true)}
        >
          {toggle}
        </ProjectMenu>
      )}
      {project === undefined && toggle}
      {open && (
        <View className={BOT_ROWS}>
          {rows.map(({ bot, clones }) => (
            <View key={bot.id}>
              {/**
               * The connector runs from the center of the bot's character, which hides its start, to the
               * middle of the clone line, 14 px under the row, as in the web client. It comes before the
               * row, so the character draws over it.
               */}
              <View>
                {clones.length > 0 && (
                  <View
                    pointerEvents="none"
                    className="absolute top-1/2 -bottom-3.5 left-7 w-6 rounded-bl-lg border-b border-l border-muted-foreground"
                  />
                )}
                <BotRow bot={bot} projectName={projectOf?.(bot)} />
              </View>
              {clones.length > 0 && <CloneGroup clones={clones} projectOf={projectOf} />}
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
