import type { BotSummary, Skill } from "@clots/contracts";
import * as Haptics from "expo-haptics";
import { ArrowUp } from "lucide-react-native";
import { useEffect, useRef, useState, type ComponentRef } from "react";
import { Pressable, View } from "react-native";
import { KeyboardEvents } from "react-native-keyboard-controller";
import Animated, { LinearTransition, ReduceMotion } from "react-native-reanimated";

import { ReferencePicker } from "@/components/reference-picker";
import { useCssVariable } from "@/hooks/use-css-variable";
import { useReferencePicker } from "@/hooks/use-reference-picker";
import { translucent } from "@/utils/translucent";
import { TextInput } from "@/components/ui/text";

/** The heights of the open field: three lines at least, and six lines before it scrolls. */
const OPEN_FIELD = { minHeight: 60, maxHeight: 120 };

/** Moves the surface between its closed and open height, with no motion when the operator asked for less. */
const HEIGHT_SPRING = LinearTransition.springify()
  .dampingRatio(1)
  .duration(300)
  .reduceMotion(ReduceMotion.System);

/**
 * Puts each button 6 from the outer edge of the surface, so the 28 circle follows the 20 corner.
 * The 1 border of the surface is the rest of the 6.
 */
const BUTTON_INSET = 5;

/** The room that the send button takes: after the closed field, and under the open one. */
const BUTTON_ROOM = 36;

/** Styles a surface that floats over the thread: the message field, and what the bot asks above it. */
export const DOCK_SURFACE = "rounded-[20px] bg-popover";

/**
 * Gives a floating surface its hairline and its shadow. The line is the text color at 10%: the
 * token is a hex color, so two more digits make it that light.
 */
export function useDockStyle() {
  const foreground = useCssVariable("--foreground");

  return {
    borderWidth: 1,
    borderColor: translucent(foreground, 0.1),
    boxShadow: "0 4px 6px -1px rgba(0, 0, 0, 0.1), 0 2px 4px -2px rgba(0, 0, 0, 0.1)",
  };
}

/**
 * The message field of a thread. Closed, it is one row that shows one line of the draft. With the
 * keyboard up, it opens into a taller field over a bar with its buttons. The send button sends the
 * text, or stops the bot while the bot works and the field is empty. A `/` or an `@` opens the
 * picker of skills or bots above it.
 */
export function Composer({
  bot,
  skills,
  bots,
  working,
  onPickerOpenChange,
  onSend,
  onStop,
}: {
  bot: BotSummary;
  skills: ReadonlyArray<Skill>;
  bots: ReadonlyArray<BotSummary>;
  working: boolean;
  /** Tells the thread that the picker shows or hides, because the picker takes the place of a card. */
  onPickerOpenChange: (open: boolean) => void;
  onSend: (text: string) => void;
  onStop: () => void;
}) {
  const [draft, setDraft] = useState("");
  const [open, setOpen] = useState(false);
  const picker = useReferencePicker({
    skills,
    bots,
    botId: bot.id,
    projectId: bot.projectId,
    text: draft,
    onChangeText: setDraft,
  });
  const pickerOpen = picker.open;

  useEffect(() => onPickerOpenChange(pickerOpen), [onPickerOpenChange, pickerOpen]);
  const dockStyle = useDockStyle();
  const field = useRef<ComponentRef<typeof TextInput>>(null);
  const mutedForeground = useCssVariable("--muted-foreground");
  const primaryForeground = useCssVariable("--primary-foreground");
  const text = draft.trim();
  const stops = working && text === "";
  const empty = !stops && text === "";

  // The field opens and closes on the frame the keyboard starts to move, so both are one motion.
  useEffect(() => {
    const shows = KeyboardEvents.addListener("keyboardWillShow", () => setOpen(true));
    const hides = KeyboardEvents.addListener("keyboardWillHide", () => setOpen(false));

    // The back button of Android hides the keyboard but keeps the focus.
    const hidden = KeyboardEvents.addListener("keyboardDidHide", () => field.current?.blur());

    return () => {
      shows.remove();
      hides.remove();
      hidden.remove();
    };
  }, []);

  const press = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

    if (stops) {
      onStop();

      return;
    }

    onSend(text);
    setDraft("");
  };

  return (
    <View>
      <View pointerEvents="box-none" className="absolute right-0 bottom-full left-0 mb-2">
        <ReferencePicker picker={picker} />
      </View>
      <Animated.View layout={HEIGHT_SPRING} className={DOCK_SURFACE} style={dockStyle}>
        {/* A press anywhere on the surface starts the message. */}
        <Pressable
          accessible={false}
          onPress={() => field.current?.focus()}
          className="min-h-[38px] justify-center"
        >
          {/* The field keeps its place in the tree in both states, so it keeps the focus and the draft. */}
          <TextInput
            ref={field}
            value={draft}
            onChangeText={setDraft}
            {...picker.fieldProps}
            placeholder={`Message ${bot.name}`}
            placeholderTextColor={mutedForeground}
            multiline
            numberOfLines={open ? undefined : 1}
            textAlignVertical={open ? "top" : "center"}
            className="text-[15px] leading-5 text-foreground"
            // Android ignores the padding classes on a text field, so the padding is a style.
            style={
              open
                ? {
                    ...OPEN_FIELD,
                    paddingHorizontal: 14,
                    paddingTop: 12,
                    paddingBottom: 4,
                    marginBottom: BUTTON_ROOM,
                  }
                : {
                    paddingHorizontal: 10,
                    paddingVertical: 6,
                    marginLeft: BUTTON_INSET,
                    marginRight: BUTTON_ROOM,
                    maxHeight: 32,
                  }
            }
          />
          <View className="absolute size-7" style={{ right: BUTTON_INSET, bottom: BUTTON_INSET }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={stops ? "Stop" : "Send"}
              disabled={empty}
              onPress={press}
              hitSlop={8}
              pressRetentionOffset={12}
            >
              {({ pressed }) => (
                <Animated.View
                  className={`size-7 items-center justify-center rounded-full bg-primary ${empty ? "opacity-50" : ""}`}
                  style={{
                    transform: [{ scale: pressed ? 0.97 : 1 }],
                    transitionProperty: "transform",
                    transitionDuration: 120,
                    transitionTimingFunction: "ease-out",
                  }}
                >
                  {stops ? (
                    <View className="size-3 rounded-[2px] bg-primary-foreground" />
                  ) : (
                    <ArrowUp size={18} color={primaryForeground} />
                  )}
                </Animated.View>
              )}
            </Pressable>
          </View>
        </Pressable>
      </Animated.View>
    </View>
  );
}
