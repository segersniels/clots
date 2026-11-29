import type { BotColor, BotShape } from "@clots/contracts";
import { Stack, usePreventRemove, useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { Character } from "@/components/character";
import { CharacterPicker } from "@/components/character-picker";
import { Button } from "@/components/ui/button";
import { PICKER_ROOM, ReferencePickerDock } from "@/components/reference-picker";
import { useCssVariable } from "@/hooks/use-css-variable";
import { useReferencePicker } from "@/hooks/use-reference-picker";
import { useStore } from "@/hooks/use-store";
import type { Server } from "@/utils/server";

import { TEMPLATES, type BotTemplate } from "@clots/client-runtime";
import { ProjectSelect } from "./project-select";
import { TemplateList, TemplatePage } from "./templates";
import { Text, TextInput } from "@/components/ui/text";

/** The views of the screen: the fields of the bot, the list of templates, and the page of one template. */
type NewBotView = "form" | "list" | "page";

/** Creates a bot, then opens it. The operator can start from a template, which fills the form. */
export function NewBot({
  server: { client },
  projectId: proposedProject,
  proposedName,
  startOnTemplates,
}: {
  server: Server;
  /** The project that the screen proposes, such as the one of the bot that was open. */
  projectId: string | null;
  /** The name that the screen proposes, such as a search that found no bot. */
  proposedName: string;
  /** Opens the screen on the list of templates, such as from the empty state. */
  startOnTemplates: boolean;
}) {
  const router = useRouter();
  const placeholder = useCssVariable("--muted-foreground");
  const [view, setView] = useState<NewBotView>(startOnTemplates ? "list" : "form");
  const [viewing, setViewing] = useState<BotTemplate>();
  const [template, setTemplate] = useState<BotTemplate | null>(null);
  const [name, setName] = useState(proposedName);
  const [instructions, setInstructions] = useState("");
  const [color, setColor] = useState<BotColor>("blue");
  const [shape, setShape] = useState<BotShape>("bean");
  const [projectId, setProjectId] = useState(proposedProject);
  const [creating, setCreating] = useState(false);
  const disabled = creating || name.trim() === "";
  const bots = useStore(client.bots);
  // The bot does not exist yet, so it has no skills to list. The picker lists the bots of its project.
  const picker = useReferencePicker({
    skills: null,
    bots,
    botId: null,
    projectId,
    text: instructions,
    onChangeText: setInstructions,
  });

  // In the templates, the back button and the back gesture go back one view and stay on the screen.
  usePreventRemove(view !== "form", () => setView(view === "page" ? "list" : "form"));

  const openTemplate = (picked: BotTemplate) => {
    setViewing(picked);
    setView("page");
  };

  const pickTemplate = (picked: BotTemplate) => {
    setTemplate(picked);
    setName(picked.name);
    setInstructions(picked.instructions);
    setShape(picked.shape);
    setColor(picked.color);
    setView("form");
  };

  const clearTemplate = () => {
    setTemplate(null);
    setName("");
    setInstructions("");
    setShape("bean");
    setColor("blue");
  };

  const create = async () => {
    if (disabled) {
      return;
    }

    setCreating(true);
    const request = {
      name: name.trim(),
      instructions,
      color,
      shape,
      projectId,
      skills: template?.skills ?? [],
    };

    try {
      const bot = await client.createBot(request);
      router.replace({ pathname: "/bots/[botId]", params: { botId: bot.id } });
    } finally {
      setCreating(false);
    }
  };

  if (view === "list") {
    return (
      <>
        <Stack.Screen options={{ title: "Templates", headerRight: () => null }} />
        <TemplateList templates={TEMPLATES} onOpen={openTemplate} />
      </>
    );
  }

  if (view === "page" && viewing !== undefined) {
    return (
      <>
        <Stack.Screen options={{ title: "", headerRight: () => null }} />
        <TemplatePage
          template={viewing}
          onBack={() => setView("list")}
          onUse={() => pickTemplate(viewing)}
        />
      </>
    );
  }

  return (
    <>
      <KeyboardAwareScrollView
        // The open picker stands over the keyboard, so the caret stays above the picker.
        bottomOffset={picker.open ? PICKER_ROOM : 16}
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        className="bg-background"
        contentContainerClassName="px-4 pb-6"
      >
        <Stack.Screen
          options={{
            title: "New bot",
            headerRight: () => (
              <Pressable accessibilityRole="button" onPress={() => setView("list")} hitSlop={8}>
                <Text className="text-base text-attention">Templates</Text>
              </Pressable>
            ),
          }}
        />

        <View className="mt-5 mb-[22px] h-20 items-center justify-end">
          <Character shape={shape} color={color} size={76} />
        </View>

        <TextInput
          value={name}
          onChangeText={setName}
          placeholder="Name your bot"
          placeholderTextColor={placeholder}
          accessibilityLabel="Name"
          autoFocus
          selectTextOnFocus={template !== null}
          returnKeyType="done"
          className="h-11 rounded-xl bg-muted text-center text-[15px] text-foreground"
          // Android ignores the padding classes on a text field, so the padding is a style.
          style={{ paddingHorizontal: 12 }}
        />

        {template !== null && (
          <View className="mt-[7px] flex-row items-center justify-center gap-1.5">
            <Text className="text-[12.5px] text-muted-foreground">
              From the {template.name} template
            </Text>
            <Text className="text-[12.5px] text-muted-foreground">·</Text>
            <Pressable accessibilityRole="button" onPress={clearTemplate} hitSlop={10}>
              <Text className="text-[12.5px] text-muted-foreground underline">Clear</Text>
            </Pressable>
          </View>
        )}

        <View className="mt-[26px]">
          <CharacterPicker
            color={color}
            shape={shape}
            onColorChange={setColor}
            onShapeChange={setShape}
          />
        </View>

        <View className="mt-[26px] gap-[7px]">
          <Text className="px-1 text-[13px] text-muted-foreground">Instructions</Text>
          <TextInput
            value={instructions}
            onChangeText={setInstructions}
            {...picker.fieldProps}
            placeholder="What this bot does and how it behaves"
            placeholderTextColor={placeholder}
            accessibilityLabel="Instructions"
            multiline
            textAlignVertical="top"
            className="max-h-64 min-h-24 rounded-xl bg-muted text-[14px] text-foreground"
            style={{ paddingHorizontal: 12, paddingVertical: 10 }}
          />
        </View>

        <View className="mt-[22px] gap-4">
          <ProjectSelect client={client} projectId={projectId} onChange={setProjectId} />
          <Button disabled={disabled} onPress={() => void create()}>
            Create bot
          </Button>
        </View>
      </KeyboardAwareScrollView>
      <ReferencePickerDock picker={picker} />
    </>
  );
}
