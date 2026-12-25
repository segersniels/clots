import type { ClotsClient } from "@clots/client-runtime";
import type { BotSummary } from "@clots/contracts";
import { useState } from "react";
import { View } from "react-native";
import { useKeyboardState } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { PICKER_ROOM, ReferencePickerDock } from "@/components/reference-picker";
import {
  Sheet,
  SheetAction,
  SheetClose,
  SheetHeader,
  SheetReferenceArea,
  SheetTitle,
  useDiscardGuard,
} from "@/components/ui/sheet";
import { Text } from "@/components/ui/text";
import { useReferencePicker } from "@/hooks/use-reference-picker";
import { useStore } from "@/hooks/use-store";

import { INSTRUCTIONS_PLACEHOLDER } from "./instructions-preview";

/** The space between the field and what is under it: the keyboard, the open picker or the edge of the screen. */
const FIELD_GAP = 12;

/** The caret of instructions that just opened, so that long instructions show their start. */
const START = { start: 0, end: 0 };

/**
 * Edits the instructions of a bot in a sheet of their own. The bot reads them when its next session
 * starts. The field fills the sheet and scrolls its own text, because the scroll view of a sheet
 * cannot follow the caret of this field.
 */
export function InstructionsForm({ client, bot }: { client: ClotsClient; bot: BotSummary }) {
  const skills = useStore(client.skills(bot.id));
  const bots = useStore(client.bots);
  const projects = useStore(client.projects);
  const [instructions, setInstructions] = useState(bot.instructions);
  const [opened, setOpened] = useState(false);
  const [fieldHeight, setFieldHeight] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [closing, setClosing] = useState(false);
  const picker = useReferencePicker({
    skills,
    bots,
    projects,
    botId: bot.id,
    projectId: bot.projectId,
    text: instructions,
    onChangeText: setInstructions,
  });
  const insets = useSafeAreaInsets();
  const keyboardHeight = useKeyboardState((state) => (state.isVisible ? state.height : 0));
  const pickerRoom = picker.open ? PICKER_ROOM : 0;
  const paddingBottom = Math.max(insets.bottom, keyboardHeight + pickerRoom) + FIELD_GAP;
  const changed = instructions.trim() !== bot.instructions.trim();

  useDiscardGuard(changed && !closing);

  const save = async () => {
    setSaving(true);
    setSaveFailed(false);

    try {
      await client.updateBot(bot.id, { instructions: instructions.trim() });
      setClosing(true);
    } catch {
      setSaveFailed(true);
      setSaving(false);
    }
  };

  return (
    <Sheet form>
      {/* The sheet closes after the guard knows that the changes are saved. */}
      {closing && <SheetClose />}
      <SheetHeader
        right={
          <SheetAction disabled={!changed || saving} onPress={() => void save()}>
            Save
          </SheetAction>
        }
      >
        <SheetTitle>Instructions</SheetTitle>
      </SheetHeader>
      <View className="flex-1 gap-3 px-5 pt-2" style={{ paddingBottom }}>
        {saveFailed && (
          <Text accessibilityRole="alert" className="px-1 text-sm text-destructive">
            The server did not save the instructions. Try again.
          </Text>
        )}
        <View
          className="flex-1"
          onLayout={({ nativeEvent }) => setFieldHeight(nativeEvent.layout.height)}
        >
          {fieldHeight > 0 && (
            <SheetReferenceArea
              {...picker.fieldProps}
              // After its first event, the field keeps its own caret.
              selection={opened ? picker.fieldProps.selection : START}
              onSelectionChange={(selection) => {
                setOpened(true);
                picker.fieldProps.onSelectionChange(selection);
              }}
              value={instructions}
              onChangeText={setInstructions}
              accessibilityLabel="Instructions"
              placeholder={INSTRUCTIONS_PLACEHOLDER}
              minHeight={fieldHeight}
              maxHeight={fieldHeight}
            />
          )}
        </View>
      </View>
      <ReferencePickerDock picker={picker} />
    </Sheet>
  );
}
