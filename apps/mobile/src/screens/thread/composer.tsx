import { MAX_UPLOAD_BYTES, type BotSummary, type Skill } from "@clots/contracts";
import * as DocumentPicker from "expo-document-picker";
import * as Haptics from "expo-haptics";
import * as ImagePicker from "expo-image-picker";
import { ArrowUp, Plus } from "lucide-react-native";
import { useRef, useState } from "react";
import { Pressable, View } from "react-native";
import { KeyboardEvents } from "react-native-keyboard-controller";
import Animated, { LinearTransition, ReduceMotion } from "react-native-reanimated";

import { ReferencePicker } from "@/components/reference-picker";
import { NativeMenu } from "@/components/ui/native-menu";
import { useBotServer } from "@/hooks/use-bot-server";
import { useCssVariable } from "@/hooks/use-css-variable";
import { useMountEffect } from "@/hooks/use-mount-effect";
import { DOCK_SURFACE, useDockStyle } from "@/hooks/use-dock-style";
import { useReferencePicker } from "@/hooks/use-reference-picker";
import { drafts, saveDraft } from "@/utils/drafts";
import { ReferenceField, type ReferenceFieldHandle } from "@/components/ui/reference-field";
import { Text } from "@/components/ui/text";

import { DraftFiles, type DraftFile } from "./draft-files";

/** The height of a line of the message. */
const LINE_HEIGHT = 20;

/** The heights of the open field: three lines at least, and six lines before it scrolls. */
const OPEN_FIELD = { minHeight: 60, maxHeight: 120 };

/** Moves the surface between its closed and open height, with no motion when the operator asked for less. */
const HEIGHT_SPRING = LinearTransition.springify()
  .dampingRatio(1)
  .duration(300)
  .reduceMotion(ReduceMotion.System);

/**
 * Puts each 32 button in the middle of the closed surface. The closed surface is 44 high inside
 * its border, as high as the search field and the buttons of a header.
 */
const BUTTON_INSET = 6;

/** The room that a button takes: before and after the closed field, and under the open one. */
const BUTTON_ROOM = 42;

/** The files of each draft. They wait here while the app runs, because a file cannot go in the storage. */
const draftFiles = new Map<string, ReadonlyArray<DraftFile>>();

/** Tells the thread that the picker is open while it is mounted, so the thread hides what the picker covers. */
function PickerOpen({ onChange }: { onChange: (open: boolean) => void }) {
  useMountEffect(() => {
    onChange(true);

    return () => onChange(false);
  });

  return null;
}

/**
 * The message field of a thread. Closed, it is one row that shows one line of the draft. With the
 * keyboard up, it opens into a taller field over a bar with its buttons. The "+" button adds photos
 * or files, which show above the field. The send button sends the text and the files, or stops the
 * bot while the bot works and the draft is empty. A `/` or an `@` opens the picker of skills or bots
 * above it.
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
  onSend: (text: string, files: ReadonlyArray<DraftFile>) => void;
  onStop: () => void;
}) {
  const [draft, setDraft] = useState(() => drafts.get().get(bot.id)?.text ?? "");
  const [files, setFiles] = useState(() => draftFiles.get(bot.id) ?? []);
  const [tooLarge, setTooLarge] = useState(false);
  const [keyboardShown, setKeyboardShown] = useState(false);
  const [focused, setFocused] = useState(false);
  // Another field of the thread can have the keyboard, and then this field stays closed.
  const open = keyboardShown && focused;

  /** Keeps the draft, so it is still there when the operator comes back to the bot or starts the app again. */
  const keepDraft = (text: string, kept: ReadonlyArray<DraftFile>) => {
    setDraft(text);
    setFiles(kept);
    draftFiles.set(bot.id, kept);
    saveDraft(bot.id, { text, fileCount: kept.length });
  };

  const picker = useReferencePicker({
    skills,
    bots,
    botId: bot.id,
    projectId: bot.projectId,
    text: draft,
    onChangeText: (text) => keepDraft(text, files),
  });
  const dockStyle = useDockStyle();
  const field = useRef<ReferenceFieldHandle>(null);
  const mutedForeground = useCssVariable("--muted-foreground");
  const botServer = useBotServer(bot.id);
  const primaryForeground = useCssVariable("--primary-foreground");
  const text = draft.trim();
  const hasContent = text !== "" || files.length > 0;
  const stops = working && !hasContent;
  const empty = !stops && !hasContent;
  // The server of the bot cannot take a message or a stop while it is offline.
  const sendDisabled = empty || botServer.offline;

  let placeholder = `Message ${bot.name}`;
  if (files.length > 0) {
    placeholder = "Add a message, or hit send";
  }

  if (botServer.offline) {
    placeholder = `${botServer.name} is offline`;
  }

  // The field opens and closes on the frame the keyboard starts to move, so both are one motion.
  useMountEffect(() => {
    const shows = KeyboardEvents.addListener("keyboardWillShow", () => setKeyboardShown(true));
    const hides = KeyboardEvents.addListener("keyboardWillHide", () => setKeyboardShown(false));

    // The back button of Android hides the keyboard but keeps the focus.
    const hidden = KeyboardEvents.addListener("keyboardDidHide", () => field.current?.blur());

    return () => {
      shows.remove();
      hides.remove();
      hidden.remove();
    };
  });

  const addFiles = (added: ReadonlyArray<DraftFile>) => {
    const accepted = added.filter((file) => file.size <= MAX_UPLOAD_BYTES);
    setTooLarge(accepted.length < added.length);
    keepDraft(draft, [...files, ...accepted]);
  };

  const pickPhotos = async () => {
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images", "videos"],
      allowsMultipleSelection: true,
      // Compresses full-resolution camera photos to cut upload size without noticeable quality loss.
      quality: 0.8,
    });

    if (picked.canceled) {
      return;
    }

    addFiles(
      picked.assets.map((asset) => ({
        uri: asset.uri,
        name: asset.fileName ?? "Photo",
        mediaType: asset.mimeType ?? "application/octet-stream",
        size: asset.fileSize ?? 0,
      })),
    );
  };

  const pickFiles = async () => {
    const picked = await DocumentPicker.getDocumentAsync({ multiple: true });
    if (picked.canceled) {
      return;
    }

    addFiles(
      picked.assets.map((asset) => ({
        uri: asset.uri,
        name: asset.name,
        mediaType: asset.mimeType ?? "application/octet-stream",
        size: asset.size ?? 0,
      })),
    );
  };

  const pasteImages = async (uris: ReadonlyArray<string>) => {
    const pasted = await Promise.all(
      uris.map(async (uri) => {
        const response = await fetch(uri);
        const image = await response.blob();

        return {
          uri,
          name: uri.slice(uri.lastIndexOf("/") + 1),
          mediaType: image.type || "image/png",
          size: image.size,
        };
      }),
    );

    addFiles(pasted);
  };

  const press = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

    if (stops) {
      onStop();

      return;
    }

    onSend(text, files);
    keepDraft("", []);
    setTooLarge(false);
  };

  return (
    <View>
      <View pointerEvents="box-none" className="absolute right-0 bottom-full left-0 mb-2">
        <ReferencePicker picker={picker} />
      </View>
      {picker.open && <PickerOpen onChange={onPickerOpenChange} />}
      <Animated.View layout={HEIGHT_SPRING} className={DOCK_SURFACE} style={dockStyle}>
        {files.length > 0 && (
          <DraftFiles
            files={files}
            onRemove={(removed) =>
              keepDraft(
                draft,
                files.filter((file) => file !== removed),
              )
            }
          />
        )}
        {tooLarge && (
          <Text className="px-3.5 pt-2 text-xs text-destructive">
            A file is larger than 10 MB and was left out.
          </Text>
        )}
        {/* A press anywhere on the surface starts the message. */}
        <Pressable
          accessible={false}
          onPress={() => field.current?.focus()}
          className="min-h-11 justify-center"
        >
          {/* The field keeps its place in the tree in both states, so it keeps the focus and the draft. */}
          <View
            style={
              open
                ? {
                    paddingHorizontal: 14,
                    paddingTop: 12,
                    paddingBottom: 4,
                    marginBottom: BUTTON_ROOM,
                  }
                : { paddingLeft: 4, paddingRight: 10, marginHorizontal: BUTTON_ROOM }
            }
          >
            <ReferenceField
              ref={field}
              value={draft}
              onChangeText={(text) => keepDraft(text, files)}
              {...picker.fieldProps}
              onFocus={() => {
                picker.fieldProps.onFocus();
                setFocused(true);
              }}
              onBlur={() => {
                picker.fieldProps.onBlur();
                setFocused(false);
              }}
              onPasteImages={(uris) => void pasteImages(uris)}
              placeholder={placeholder}
              editable={!botServer.offline}
              fontSize={15}
              lineHeight={LINE_HEIGHT}
              minHeight={open ? OPEN_FIELD.minHeight : LINE_HEIGHT}
              maxHeight={open ? OPEN_FIELD.maxHeight : LINE_HEIGHT}
              singleLine={!open}
            />
          </View>
          <View
            pointerEvents={botServer.offline ? "none" : "auto"}
            className={`absolute size-8 ${botServer.offline ? "opacity-50" : ""}`}
            style={{ left: BUTTON_INSET, bottom: BUTTON_INSET }}
          >
            <NativeMenu
              actions={[
                { id: "photos", title: "Photos", image: "photo" },
                { id: "files", title: "Files", image: "doc" },
              ]}
              onPressAction={(event) =>
                void (event.nativeEvent.event === "photos" ? pickPhotos() : pickFiles())
              }
            >
              <View
                accessibilityRole="button"
                accessibilityLabel="Attach files"
                accessibilityState={{ disabled: botServer.offline }}
                hitSlop={8}
                className="size-8 items-center justify-center rounded-full bg-muted"
              >
                <Plus size={18} color={mutedForeground} />
              </View>
            </NativeMenu>
          </View>
          <View className="absolute size-8" style={{ right: BUTTON_INSET, bottom: BUTTON_INSET }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={stops ? "Stop" : "Send"}
              disabled={sendDisabled}
              onPress={press}
              hitSlop={8}
              pressRetentionOffset={12}
            >
              {({ pressed }) => (
                <Animated.View
                  className={`size-8 items-center justify-center rounded-full bg-primary ${sendDisabled ? "opacity-50" : ""}`}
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
