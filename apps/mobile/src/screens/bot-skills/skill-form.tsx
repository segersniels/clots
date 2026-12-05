import {
  finishSkillName,
  SKILL_SAVE_FAILURES,
  skillSaveFailureOf,
  slugWhileTyping,
  type ClotsClient,
} from "@clots/client-runtime";
import type { BotSkill, BotSummary } from "@clots/contracts";
import { Box } from "lucide-react-native";
import { useState } from "react";
import { Alert } from "react-native";

import {
  Sheet,
  SheetAction,
  SheetBody,
  SheetClose,
  SheetDestructive,
  SheetField,
  SheetHeader,
  SheetInput,
  SheetNotice,
  SheetTextArea,
  SheetTitle,
  useDiscardGuard,
} from "@/components/ui/sheet";
import { Text } from "@/components/ui/text";
import { useCssVariable } from "@/hooks/use-css-variable";
import { useStore } from "@/hooks/use-store";

/** Tells the operator that the server no longer has the skill that they edit. */
const SKILL_MISSING = "This skill was deleted. Close this and add it again.";

/**
 * Adds a skill in a sheet, or edits one with `skill`. A name that the operator's own Claude Code
 * skills also use gets a note, because this bot then uses its own skill instead.
 */
export function SkillForm({
  client,
  bot,
  skill,
}: {
  client: ClotsClient;
  bot: BotSummary;
  skill: BotSkill | undefined;
}) {
  const own = useStore(client.botSkills(bot.id));
  const listed = useStore(client.skills(bot.id));
  const [name, setName] = useState(skill?.name ?? "");
  const [description, setDescription] = useState(skill?.description ?? "");
  const [body, setBody] = useState(skill?.body ?? "");
  const [saving, setSaving] = useState(false);
  const [closing, setClosing] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const skillColor = useCssVariable("--skill");

  const ownNames = new Set((own ?? []).map((other) => other.name));
  // An operator skill of an own skill's name is not listed, but the own skill marks it.
  const operatorNames = new Set(
    listed
      .filter((other) => !ownNames.has(other.name) || other.replaces === true)
      .map((other) => other.name),
  );

  const finished = {
    name: finishSkillName(name),
    description: description.trim(),
    body: body.trim(),
  };
  const taken = finished.name !== skill?.name && ownNames.has(finished.name);
  const changed =
    finished.name !== (skill?.name ?? "") ||
    finished.description !== (skill?.description ?? "") ||
    finished.body !== (skill?.body ?? "");
  const canSave =
    finished.name !== "" &&
    finished.description !== "" &&
    finished.body !== "" &&
    changed &&
    !taken &&
    !saving;

  useDiscardGuard(changed && !closing);

  const save = async () => {
    setSaving(true);
    // The compiler cannot compile optional chaining inside a try block.
    const editedName = skill?.name;

    try {
      await client.saveBotSkill(bot.id, finished, editedName);
      setClosing(true);
    } catch (error) {
      setFailure(skillSaveFailureOf(error, SKILL_MISSING));
      setSaving(false);
    }
  };

  const confirmDelete = (skillName: string) =>
    Alert.alert(
      `Delete ${skillName}?`,
      `${bot.name} stops using this skill, and its folder is deleted. You cannot undo this.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => {
            // The list follows the skill files, so a skill that the server did not delete stays in the list.
            client.deleteBotSkill(bot.id, skillName).catch(() => {});
            setClosing(true);
          },
        },
      ],
    );

  return (
    <Sheet form>
      {/* The sheet closes after the guard knows that the changes are saved or deleted. */}
      {closing && <SheetClose />}
      <SheetHeader
        right={
          <SheetAction disabled={!canSave} onPress={() => void save()}>
            {skill === undefined ? "Add skill" : "Save"}
          </SheetAction>
        }
      >
        <SheetTitle>{skill === undefined ? "New skill" : "Edit skill"}</SheetTitle>
      </SheetHeader>
      <SheetBody>
        <SheetField label="Name">
          <SheetInput
            icon={Box}
            iconColor={skillColor}
            value={name}
            onChangeText={(text) => {
              setName(slugWhileTyping(text));
              setFailure(null);
            }}
            accessibilityLabel="Name"
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="off"
            spellCheck={false}
            placeholder="pricing-page"
          />
        </SheetField>

        <SheetField label="Use it when">
          <SheetTextArea
            value={description}
            onChangeText={setDescription}
            accessibilityLabel="Use it when"
            placeholder="You change prices, plans or the pricing page."
          />
          {operatorNames.has(finished.name) && (
            <SheetNotice>
              Replaces your own {finished.name} skill for {bot.name}.
            </SheetNotice>
          )}
        </SheetField>

        <SheetField label="Steps">
          <SheetTextArea
            mono
            minHeight={148}
            value={body}
            onChangeText={setBody}
            accessibilityLabel="Steps"
            autoCapitalize="none"
            spellCheck={false}
            placeholder={
              "1. Read the current pricing page.\n2. List what changes, and why.\n3. Show me the new copy before you publish."
            }
          />
          {(taken || failure !== null) && (
            <Text accessibilityRole="alert" className="px-1 text-sm text-destructive">
              {taken ? SKILL_SAVE_FAILURES.taken : failure}
            </Text>
          )}
        </SheetField>

        {skill !== undefined && (
          <SheetDestructive onPress={() => confirmDelete(skill.name)}>Delete</SheetDestructive>
        )}
      </SheetBody>
    </Sheet>
  );
}
