import type { ClotsClient } from "@clots/client-runtime";
import type { BotSkill, BotSummary } from "@clots/contracts";
import { useRouter } from "expo-router";
import { Box } from "lucide-react-native";
import { useEffect, useState } from "react";
import { Alert } from "react-native";

import {
  Sheet,
  SheetAction,
  SheetBody,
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

/** Claude Code takes skill names of up to 64 characters. */
const MAX_NAME = 64;

/** Turns typed text into a skill name while the operator types: lowercase, and a hyphen for any other character. */
const slugWhileTyping = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .slice(0, MAX_NAME);

/** Finishes a typed skill name: one hyphen between words, and none at the ends. */
const finishName = (name: string) => name.replace(/-+/g, "-").replace(/^-|-$/g, "");

/** Tells the operator why the server did not save a skill. */
const SAVE_FAILURES = {
  name: "Use lowercase letters, digits and hyphens for the name.",
  taken: "This bot already has a skill with this name.",
  missing: "This skill was deleted. Close this and add it again.",
} as const;

/** Reads the reason of a failed save and gives the text for the operator. */
const failureOf = (error: unknown) => {
  const known =
    typeof error === "object" &&
    error !== null &&
    "reason" in error &&
    typeof error.reason === "string" &&
    error.reason in SAVE_FAILURES;

  if (!known) {
    return "The skill could not be saved.";
  }

  return SAVE_FAILURES[error.reason as keyof typeof SAVE_FAILURES];
};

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
  const router = useRouter();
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

  const finished = { name: finishName(name), description: description.trim(), body: body.trim() };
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

  // The sheet closes after the guard knows that the changes are saved or deleted.
  useEffect(() => {
    if (closing) {
      router.back();
    }
  }, [closing, router]);

  const save = async () => {
    setSaving(true);
    // The compiler cannot compile optional chaining inside a try block.
    const editedName = skill?.name;

    try {
      await client.saveBotSkill(bot.id, finished, editedName);
      setClosing(true);
    } catch (error) {
      setFailure(failureOf(error));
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
              {taken ? SAVE_FAILURES.taken : failure}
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
