import {
  findReferenceQuery,
  knownNames,
  matchItems,
  mentionableBots,
  botsByMention,
  type KnownNames,
  type ReferenceKind,
} from "@clots/client-runtime";
import type { BotId, BotSummary, Project, Skill } from "@clots/contracts";
import * as Haptics from "expo-haptics";
import { useState } from "react";

/** The most items that the picker lists at once. The operator narrows the list by typing. */
const MAX_LISTED_ITEMS = 50;

/** One row of the picker: a skill, or a bot with its character. */
export interface PickerItem {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly bot?: BotSummary;
  /** The name in the text, when it is not the listed name, such as `Engineer (Site)`. */
  readonly mention?: string;
}

/** The caret or the selected part of a text. */
export interface TextSelection {
  readonly start: number;
  readonly end: number;
}

/** What the reference field needs so the picker can follow the caret, and so it can draw the chips. */
export interface ReferenceFieldProps {
  readonly selection: TextSelection | undefined;
  readonly onSelectionChange: (selection: TextSelection) => void;
  readonly onFocus: () => void;
  readonly onBlur: () => void;
  /** The skills and the bots that the text can name. */
  readonly known: KnownNames;
  readonly bots: ReadonlyArray<BotSummary>;
}

/** What the picker shows, and what the reference field needs. */
export interface ReferencePickerState {
  readonly open: boolean;
  readonly kind: ReferenceKind;
  readonly items: ReadonlyArray<PickerItem>;
  readonly emptyText: string;
  readonly pick: (item: PickerItem) => void;
  readonly fieldProps: ReferenceFieldProps;
}

/**
 * Follows what the operator types in a text field, and lists the skills after `/` or the bots after
 * `@`. A pick puts `/name` or `@Name` in the text, which is what the bot reads.
 */
export function useReferencePicker({
  skills,
  bots,
  projects,
  botId,
  projectId,
  text,
  onChangeText,
}: {
  /** The skills of the bot. A field for a bot that does not exist yet has none, and passes `null`. */
  skills: ReadonlyArray<Skill> | null;
  bots: ReadonlyArray<BotSummary>;
  projects: ReadonlyArray<Project>;
  botId: BotId | null;
  projectId: string | null;
  text: string;
  onChangeText: (text: string) => void;
}): ReferencePickerState {
  const [caret, setCaret] = useState(text.length);
  const [focused, setFocused] = useState(false);
  const [caretAfterPick, setCaretAfterPick] = useState<number>();
  // A form opens on saved text that can end in a reference, so the picker waits for the caret.
  const typed = focused ? findReferenceQuery(text, Math.min(caret, text.length)) : null;
  const query = typed?.kind === "skill" && skills === null ? null : typed;
  const kind = query?.kind ?? "skill";

  const source: ReadonlyArray<PickerItem> =
    kind === "bot"
      ? mentionableBots(bots, projects, botId, projectId).map((item) => ({
          ...item,
          id: item.bot.id,
          name: item.bot.name,
        }))
      : (skills ?? []).map((skill) => ({ ...skill, id: skill.name }));
  const items = query === null ? [] : matchItems(source, query.query).slice(0, MAX_LISTED_ITEMS);

  const pick = (item: PickerItem) => {
    if (query === null) {
      return;
    }

    const reference = `${kind === "bot" ? "@" : "/"}${item.mention ?? item.name} `;
    const position = query.start + reference.length;

    void Haptics.selectionAsync();
    onChangeText(text.slice(0, query.start) + reference + text.slice(caret));
    setCaret(position);
    setCaretAfterPick(position);
  };

  const mentionedBots = botsByMention(bots, projects, projectId);

  let emptyText = "No skill matches.";
  if (kind === "bot") {
    emptyText = "No bot matches.";
  } else if (skills?.length === 0) {
    // A new bot lists its skills a moment after it opens.
    emptyText = "Loading the skills…";
  }

  return {
    open: query !== null,
    kind,
    items,
    emptyText,
    pick,
    fieldProps: {
      onFocus: () => setFocused(true),
      onBlur: () => setFocused(false),
      // The field puts the caret after the reference once, and then the operator moves it again.
      selection:
        caretAfterPick === undefined ? undefined : { start: caretAfterPick, end: caretAfterPick },
      onSelectionChange: ({ start, end }) => {
        setCaret(end);

        if (start === caretAfterPick) {
          setCaretAfterPick(undefined);
        }
      },
      known: knownNames(
        (skills ?? []).map((skill) => skill.name),
        mentionedBots.map((bot) => bot.name),
      ),
      bots: mentionedBots,
    },
  };
}
