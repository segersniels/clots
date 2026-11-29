import type { ClotsClient } from "@clots/client-runtime";
import type { BotSkill, BotSummary } from "@clots/contracts";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { Button } from "@/components/ui/button";
import { useCssVariable } from "@/hooks/use-css-variable";

import { BoxIcon } from "./box-icon";
import { Text, TextInput } from "@/components/ui/text";

/** Claude Code takes skill names of up to 64 characters. */
const MAX_NAME = 64;

/** The look of a field of the form. */
const FIELD = "rounded-lg bg-muted text-sm text-foreground";

/** The look of the label above a field. */
const LABEL = "px-1 text-[13px] text-muted-foreground";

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
  missing: "This skill was deleted. Cancel and add it again.",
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
 * Adds a skill, or edits one with `skill`. A name that the operator's own Claude Code skills also
 * use gets a note, because this bot then uses its own skill instead.
 */
export function SkillForm({
  client,
  bot,
  skill,
  ownNames,
  operatorNames,
  onDone,
  onDelete,
}: {
  client: ClotsClient;
  bot: BotSummary;
  skill: BotSkill | undefined;
  ownNames: ReadonlySet<string>;
  operatorNames: ReadonlySet<string>;
  onDone: () => void;
  onDelete: () => void;
}) {
  const [name, setName] = useState(skill?.name ?? "");
  const [description, setDescription] = useState(skill?.description ?? "");
  const [body, setBody] = useState(skill?.body ?? "");
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const placeholder = useCssVariable("--muted-foreground");
  const finished = { name: finishName(name), description: description.trim(), body: body.trim() };
  const taken = finished.name !== skill?.name && ownNames.has(finished.name);
  const changed =
    skill === undefined ||
    finished.name !== skill.name ||
    finished.description !== skill.description ||
    finished.body !== skill.body;
  const canSave =
    finished.name !== "" &&
    finished.description !== "" &&
    finished.body !== "" &&
    changed &&
    !taken &&
    !saving;

  const save = async () => {
    setSaving(true);
    // The compiler cannot compile optional chaining inside a try block.
    const editedName = skill?.name;

    try {
      await client.saveBotSkill(bot.id, finished, editedName);
      onDone();
    } catch (error) {
      setFailure(failureOf(error));
      setSaving(false);
    }
  };

  return (
    <View className="gap-4 px-4 pb-4">
      {/* The actions sit above the fields, so the keyboard does not cover them. */}
      <View className="flex-row items-center justify-between">
        <Button variant="outline" onPress={onDone}>
          Cancel
        </Button>
        <Text className="text-base font-semibold text-foreground">
          {skill === undefined ? "New skill" : "Edit skill"}
        </Text>
        <Button disabled={!canSave} onPress={() => void save()}>
          {skill === undefined ? "Add skill" : "Save"}
        </Button>
      </View>

      <View className="gap-1.5">
        <Text className={LABEL}>Name</Text>
        <View className={`h-10 flex-row items-center gap-2 pl-3 ${FIELD}`}>
          <BoxIcon size={16} />
          <TextInput
            value={name}
            onChangeText={(text) => {
              setName(slugWhileTyping(text));
              setFailure(null);
            }}
            autoFocus={skill === undefined}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="off"
            spellCheck={false}
            placeholder="pricing-page"
            placeholderTextColor={placeholder}
            className="h-10 flex-1 text-sm font-medium text-foreground"
            // Android ignores the padding classes on a text field, so the padding is a style.
            style={{ paddingLeft: 0, paddingRight: 12, paddingVertical: 0 }}
          />
        </View>
      </View>

      <View className="gap-1.5">
        <Text className={LABEL}>Use it when</Text>
        <TextInput
          value={description}
          onChangeText={setDescription}
          placeholder="You change prices, plans or the pricing page."
          placeholderTextColor={placeholder}
          className={`h-10 ${FIELD}`}
          // Android ignores the padding classes on a text field, so the padding is a style.
          style={{ paddingHorizontal: 12, paddingVertical: 0 }}
        />
      </View>

      {operatorNames.has(finished.name) && (
        <View className="flex-row items-center gap-2 rounded-[10px] bg-muted px-3 py-2">
          <BoxIcon size={15} />
          <Text className="flex-1 text-[13px] text-skill">
            Replaces your own {finished.name} skill for {bot.name}.
          </Text>
        </View>
      )}

      <View className="gap-1.5">
        <Text className={LABEL}>Steps</Text>
        <TextInput
          value={body}
          onChangeText={setBody}
          multiline
          autoCapitalize="none"
          spellCheck={false}
          textAlignVertical="top"
          placeholder={
            "1. Read the current pricing page.\n2. List what changes, and why.\n3. Show me the new copy before you publish."
          }
          placeholderTextColor={placeholder}
          className={`h-40 leading-5 ${FIELD}`}
          // Android ignores the padding classes on a text field, so the padding is a style.
          style={{ paddingHorizontal: 12, paddingVertical: 10 }}
        />
      </View>

      {(taken || failure !== null) && (
        <Text accessibilityRole="alert" className="-mt-2 px-1 text-[13px] text-destructive">
          {taken ? SAVE_FAILURES.taken : failure}
        </Text>
      )}

      {skill !== undefined && (
        <Pressable accessibilityRole="button" onPress={onDelete} hitSlop={8} className="self-start">
          <Text className="px-1 text-sm font-medium text-destructive">Delete</Text>
        </Pressable>
      )}
    </View>
  );
}
