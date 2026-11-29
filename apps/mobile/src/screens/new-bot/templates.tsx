import type { BotSkill } from "@clots/contracts";
import { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";

import { Character } from "@/components/character";
import { Chevron } from "@/components/chevron";
import { Markdown } from "@/components/markdown";
import { Button } from "@/components/ui/button";

import type { BotTemplate } from "@clots/client-runtime";
import { Text } from "@/components/ui/text";

/** Lists the templates, one row each. A press opens the template's page. */
export function TemplateList({
  templates,
  onOpen,
}: {
  templates: ReadonlyArray<BotTemplate>;
  onOpen: (template: BotTemplate) => void;
}) {
  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      className="bg-background"
      contentContainerClassName="px-2 pb-6"
    >
      <Text className="mt-1 mb-2.5 px-2.5 text-[13px] text-muted-foreground">
        Start from a ready-made bot. You can change everything later.
      </Text>
      <View className="gap-1">
        {templates.map((template) => (
          <Pressable
            key={template.id}
            accessibilityRole="button"
            onPress={() => onOpen(template)}
            className="flex-row items-center gap-2.5 rounded-xl px-2.5 py-2 active:bg-accent"
          >
            <Character shape={template.shape} color={template.color} />
            <View className="min-w-0 flex-1">
              <Text className="text-base font-medium text-foreground">{template.name}</Text>
              <Text numberOfLines={2} className="text-[13px] text-muted-foreground">
                {template.description}
              </Text>
            </View>
          </Pressable>
        ))}
      </View>
    </ScrollView>
  );
}

/** One skill: its name and when the bot loads it. A press unfolds its text. */
function SkillRow({ skill }: { skill: BotSkill }) {
  const [open, setOpen] = useState(false);

  return (
    <View className="rounded-xl bg-muted">
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(!open)}
        className="flex-row items-start gap-2.5 py-2.5 pr-3 pl-3.5"
      >
        <View className="min-w-0 flex-1">
          <Text className="text-[13.5px] font-medium text-foreground">{skill.name}</Text>
          <Text className="text-[12.5px] text-muted-foreground">{skill.description}</Text>
        </View>
        <Chevron open={open} />
      </Pressable>
      {open && (
        <View className="px-3.5 pb-3">
          <Markdown>{skill.body}</Markdown>
        </View>
      )}
    </View>
  );
}

/** Shows what a template makes: its character, its description, its instructions and its skills. */
export function TemplatePage({
  template,
  onBack,
  onUse,
}: {
  template: BotTemplate;
  onBack: () => void;
  onUse: () => void;
}) {
  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      className="bg-background"
      contentContainerClassName="px-4 pb-6"
    >
      <View className="items-center">
        <View className="h-[104px] justify-end">
          <Character shape={template.shape} color={template.color} size={96} />
        </View>
        <Text className="mt-3.5 mb-0.5 text-[22px] font-semibold tracking-[-0.015em] text-foreground">
          {template.name}
        </Text>
        <Text className="max-w-[330px] text-center text-[13.5px] text-muted-foreground">
          {template.description}
        </Text>
      </View>

      <Text className="mt-[22px] mb-[7px] px-1 text-[13px] text-muted-foreground">
        Instructions
      </Text>
      <View className="rounded-xl bg-muted px-3.5 py-3">
        <Markdown>{template.instructions}</Markdown>
      </View>

      {template.skills.length > 0 && (
        <>
          <Text className="mt-[22px] mb-[7px] px-1 text-[13px] text-muted-foreground">Skills</Text>
          <View className="gap-1">
            {template.skills.map((skill) => (
              <SkillRow key={`${template.id}-${skill.name}`} skill={skill} />
            ))}
          </View>
          <Text className="mt-1.5 px-1 text-[12px] text-muted-foreground">
            Only this bot gets them. A skill loads when a task matches it, and you can edit them in
            the bot's details.
          </Text>
        </>
      )}

      <View className="mt-6 flex-row justify-end gap-2">
        <Button variant="outline" onPress={onBack}>
          Back
        </Button>
        <Button onPress={onUse}>Use template</Button>
      </View>
    </ScrollView>
  );
}
