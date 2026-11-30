import type { ClotsClient } from "@clots/client-runtime";
import type { BotId, BotSummary } from "@clots/contracts";
import { Check } from "lucide-react-native";
import { useRef, useState, type ComponentRef } from "react";
import { Keyboard, Pressable, useColorScheme, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { Character } from "@/components/character";
import { PICKER_ROOM, ReferencePicker } from "@/components/reference-picker";
import { ReferenceField, type ReferenceFieldHandle } from "@/components/ui/reference-field";
import { Text } from "@/components/ui/text";
import { useBotInstructions } from "@/screens/bot-details/bot-instructions";

/** The examples that a press puts in the field, for the operator to change. */
const STARTERS = [
  {
    label: "Review pull requests",
    text: "Review the open pull requests every morning. Point out bugs and missing tests, and keep your comments short.",
  },
  {
    label: "Write a morning briefing",
    text: "Write me a short briefing every morning: my meetings of the day, the emails that need an answer, and the news in my field.",
  },
  {
    label: "Watch mentions of my product",
    text: "Watch for mentions of my product on X, Reddit and Hacker News. Tell me about each one that needs an answer.",
  },
  {
    label: "Plan my week",
    text: "Help me plan my week every Monday morning: list my meetings and deadlines, and give each task a time.",
  },
];

/** Makes the eyes look down at the field while the operator types in it. */
const LOOK_AT_FIELD = { x: 0, y: 0.87 };

/** Makes the eyes look further down, at the message field, once the field is done. */
const LOOK_AT_COMPOSER = { x: 0, y: 1 };

/** The green of the check, as the web client has it: emerald 500 on light, and emerald 400 on dark. */
const CHECK_COLOR = { light: "#10b981", dark: "#34d399" };

/** The bots whose instructions the operator skipped. The thread asks again after the app starts again. */
const skippedBots = new Set<BotId>();

/** What the empty thread shows: the field for the instructions, the saved instructions, or one line after a skip. */
type Step = "field" | "saved" | "skipped";

/**
 * Asks for the instructions of a bot whose thread has no messages yet. They are optional: the
 * operator can skip them and send a message. The text is the same as Instructions in the details.
 */
export function EmptyThread({
  client,
  bot,
  topRoom,
  bottomRoom,
}: {
  client: ClotsClient;
  bot: BotSummary;
  /** The room that the header takes over the thread. */
  topRoom: number;
  /** The room that the message field takes over the thread. */
  bottomRoom: number;
}) {
  // A clone has the instructions of the bot that it mirrors, so it never asks for its own.
  const isClone = bot.clonedFrom !== null;
  const [step, setStep] = useState<Step>(() => {
    if (isClone || bot.instructions.trim() !== "") {
      return "saved";
    }

    return skippedBots.has(bot.id) ? "skipped" : "field";
  });
  const { fieldProps, picker } = useBotInstructions(client, bot);
  const [typing, setTyping] = useState(false);
  const [hops, setHops] = useState(0);
  const field = useRef<ReferenceFieldHandle>(null);
  const thread = useRef<ComponentRef<typeof KeyboardAwareScrollView>>(null);
  const checkColor = CHECK_COLOR[useColorScheme() === "dark" ? "dark" : "light"];
  const text = fieldProps.value;
  const empty = text.trim() === "";

  const finish = () => {
    // The field saves its text when it loses the focus.
    Keyboard.dismiss();

    if (text.trim() !== bot.instructions) {
      void client.updateBot(bot.id, { instructions: text.trim() });
    }

    setStep("saved");
    setHops((count) => count + 1);
  };

  const skip = () => {
    Keyboard.dismiss();
    skippedBots.add(bot.id);
    setStep("skipped");
  };

  const edit = () => {
    skippedBots.delete(bot.id);
    setStep("field");
  };

  let gaze = typing ? LOOK_AT_FIELD : undefined;
  if (step !== "field") {
    gaze = LOOK_AT_COMPOSER;
  }

  return (
    // The view ends at the keyboard, so the picker in it stands above the keyboard.
    <View className="flex-1">
      <KeyboardAwareScrollView
        bottomOffset={picker.open ? bottomRoom + PICKER_ROOM : bottomRoom}
        keyboardShouldPersistTaps="handled"
        contentContainerClassName="grow items-center justify-center px-4"
        ref={thread}
        // The open picker covers the end of the thread, so the thread gets room and scrolls the field above it.
        onContentSizeChange={() => {
          if (picker.open) {
            thread.current?.scrollToEnd();
          }
        }}
        contentContainerStyle={{
          paddingTop: topRoom + 12,
          paddingBottom: bottomRoom + 12 + (picker.open ? PICKER_ROOM : 0),
        }}
      >
        <View className="mb-3.5">
          <Character shape={bot.shape} color={bot.color} size={96} gaze={gaze} hops={hops} />
        </View>

        {step === "field" && (
          <View className="w-full items-center">
            <Text className="mb-1 text-center text-[20px] font-semibold tracking-[-0.2px] text-foreground">
              What should {bot.name} do?
            </Text>
            <Text className="mb-[18px] max-w-[300px] text-center text-sm text-muted-foreground">
              Give it instructions before its first message. You can change them later in its
              details.
            </Text>

            <View className="w-full rounded-2xl bg-muted px-1 pt-1.5 pb-2.5">
              <Pressable
                accessible={false}
                onPress={() => field.current?.focus()}
                className="px-2.5 py-1.5"
              >
                <ReferenceField
                  ref={field}
                  {...fieldProps}
                  onFocus={() => {
                    fieldProps.onFocus();
                    setTyping(true);
                  }}
                  onBlur={() => {
                    fieldProps.onBlur();
                    setTyping(false);
                  }}
                  accessibilityLabel="Instructions"
                  placeholder="For example: review the open pull requests every morning and point out bugs."
                  fontSize={14.5}
                  lineHeight={21}
                  minHeight={66}
                  maxHeight={228}
                />
              </Pressable>
              <View className="mt-2 flex-row items-center gap-1 px-2.5">
                {empty && <Text className="text-xs text-muted-foreground">Optional</Text>}
                <Pressable
                  accessibilityRole="button"
                  onPress={skip}
                  hitSlop={6}
                  className="ml-auto h-8 justify-center rounded-full px-3 active:bg-accent"
                >
                  <Text className="text-sm font-medium text-muted-foreground">Skip</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ disabled: empty }}
                  disabled={empty}
                  onPress={finish}
                  hitSlop={6}
                  className={`h-8 justify-center rounded-full bg-primary px-3.5 active:opacity-80 ${empty ? "opacity-50" : ""}`}
                >
                  <Text className="text-sm font-medium text-primary-foreground">Save</Text>
                </Pressable>
              </View>
            </View>

            {empty && (
              <View className="flex-row flex-wrap justify-center gap-2 pt-3.5">
                {STARTERS.map((starter) => (
                  <Pressable
                    key={starter.label}
                    accessibilityRole="button"
                    onPress={() => {
                      fieldProps.onChangeText(starter.text);
                      field.current?.focus();
                    }}
                    hitSlop={4}
                    className="h-[30px] justify-center rounded-full border border-border px-3 active:bg-muted"
                  >
                    <Text className="text-[13px] text-muted-foreground">{starter.label}</Text>
                  </Pressable>
                ))}
              </View>
            )}
          </View>
        )}

        {step !== "field" && (
          <View className="w-full items-center">
            <Text className="mb-1 text-center text-[20px] font-semibold tracking-[-0.2px] text-foreground">
              {bot.name}
            </Text>
            <Text className="max-w-[300px] text-center text-sm text-muted-foreground">
              Send {bot.name} its first message.
            </Text>

            {step === "saved" && !isClone && (
              <View className="mt-[18px] w-full flex-row gap-3 rounded-2xl bg-muted px-3.5 py-3">
                <View className="min-w-0 flex-1">
                  <View className="mb-0.5 flex-row items-center gap-1.5">
                    <Check size={14} color={checkColor} />
                    <Text className="text-xs text-muted-foreground">Instructions</Text>
                  </View>
                  <Text numberOfLines={2} className="text-sm text-foreground">
                    {bot.instructions}
                  </Text>
                </View>
                <Pressable accessibilityRole="button" onPress={edit} hitSlop={12}>
                  <Text className="text-[13px] text-muted-foreground">Edit</Text>
                </Pressable>
              </View>
            )}

            {step === "skipped" && (
              <Text className="mt-[18px] text-[13.5px] text-muted-foreground">
                No instructions yet.{" "}
                <Text onPress={edit} className="text-[13.5px] font-medium text-foreground">
                  Add them
                </Text>
              </Text>
            )}
          </View>
        )}
      </KeyboardAwareScrollView>
      {/* The picker stands on the message field. */}
      <View
        pointerEvents="box-none"
        className="absolute inset-x-0 px-3 pb-2"
        style={{ bottom: bottomRoom }}
      >
        <ReferencePicker picker={picker} />
      </View>
    </View>
  );
}
