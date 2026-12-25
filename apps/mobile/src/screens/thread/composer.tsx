import { MAX_UPLOAD_BYTES, type BotSummary, type Project, type Skill } from "@clots/contracts";
import * as DocumentPicker from "expo-document-picker";
import * as Haptics from "expo-haptics";
import * as ImagePicker from "expo-image-picker";
import { ArrowUp, Plus } from "lucide-react-native";
import { type RefObject, useState } from "react";
import { Pressable, View } from "react-native";
import { KeyboardEvents } from "react-native-keyboard-controller";
import Animated, {
  ReduceMotion,
  withSpring,
  type LayoutAnimationsValues,
} from "react-native-reanimated";

import { ReferencePicker } from "@/components/reference-picker";
import { GlassSurface } from "@/components/ui/glass-surface";
import { NativeMenu } from "@/components/ui/native-menu";
import { useBotServer } from "@/hooks/use-bot-server";
import { useCssVariable } from "@/hooks/use-css-variable";
import { useMountEffect } from "@/hooks/use-mount-effect";
import { useDockStyle } from "@/hooks/use-dock-style";
import { useReferencePicker } from "@/hooks/use-reference-picker";
import { drafts, saveDraft } from "@/utils/drafts";
import { ReferenceField, type ReferenceFieldHandle } from "@/components/ui/reference-field";
import { Text } from "@/components/ui/text";

import { DraftFiles, type DraftFile } from "./draft-files";

/** The size of the text of the message, the body size of iOS. */
const FONT_SIZE = 17;

/** The height of a line of the message. */
const LINE_HEIGHT = 22;

/** The field grows to four lines, and then it scrolls its text. The native editor measures no more than four lines. */
const MAX_FIELD_HEIGHT = LINE_HEIGHT * 4;

/** Half the height of the one-row surface with its border, so the row is a pill. */
const SURFACE_RADIUS = 23;

/** The border of the surface. The buttons lie next to the surface, so they keep clear of the border themselves. */
const SURFACE_BORDER = 1;

/** The spring of the top edge of the surface, and of the thread over it. It has no motion when the operator asked for less. */
export const HEIGHT_SPRING = { dampingRatio: 1, duration: 300, reduceMotion: ReduceMotion.System };

/**
 * Puts each 32 button in the middle of the one-row surface. The row is 44 high inside its border,
 * as high as the search field and the buttons of a header.
 */
const BUTTON_INSET = 6;

/** The room that a button takes: before and after the field in one row, and under the field that wraps. */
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
 * The message field of a thread. It is one row with its buttons beside the text. When the text wraps,
 * the buttons move to a bar under it and the field grows line by line. The "+" button adds photos
 * or files, which show above the field. The send button sends the text and the files, or stops the
 * bot while the bot works and the draft is empty. A `/` or an `@` opens the picker of skills or bots
 * above it.
 */
export function Composer({
  bot,
  skills,
  bots,
  projects,
  working,
  replying,
  field,
  onPickerOpenChange,
  onHeightChange,
  onSend,
  onStop,
}: {
  bot: BotSummary;
  skills: ReadonlyArray<Skill>;
  bots: ReadonlyArray<BotSummary>;
  projects: ReadonlyArray<Project>;
  working: boolean;
  /** The operator writes a reply to one message. */
  replying: boolean;
  /** The text field, which the thread focuses when a reply opens. */
  field: RefObject<ReferenceFieldHandle | null>;
  /** Tells the thread that the picker shows or hides, because the picker takes the place of a card. */
  onPickerOpenChange: (open: boolean) => void;
  /** Tells the thread the new height at the moment that the field starts to move there. It is a worklet, so the two move together. */
  onHeightChange: (height: number) => void;
  onSend: (text: string, files: ReadonlyArray<DraftFile>) => void;
  onStop: () => void;
}) {
  const [draft, setDraft] = useState(() => drafts.get().get(bot.id)?.text ?? "");
  const [files, setFiles] = useState(() => draftFiles.get(bot.id) ?? []);
  const [tooLarge, setTooLarge] = useState(false);
  const [wraps, setWraps] = useState(false);

  /** Keeps the draft, so it is still there when the operator comes back to the bot or starts the app again. */
  const keepDraft = (text: string, kept: ReadonlyArray<DraftFile>) => {
    // The buttons go back beside the field only when it is empty, so they do not jump at the end of a line.
    if (text === "") {
      setWraps(false);
    }

    setDraft(text);
    setFiles(kept);
    draftFiles.set(bot.id, kept);
    saveDraft(bot.id, { text, fileCount: kept.length });
  };

  /**
   * Moves only the top edge of the surface to its new height. The bottom edge stands on the keyboard or
   * the edge of the screen, so it keeps its place there, and so do the buttons on it.
   */
  const growUpward = (values: LayoutAnimationsValues) => {
    "worklet";

    onHeightChange(values.targetHeight);

    return {
      initialValues: {
        originY: values.targetOriginY + values.targetHeight - values.currentHeight,
        height: values.currentHeight,
      },
      animations: {
        originY: withSpring(values.targetOriginY, HEIGHT_SPRING),
        height: withSpring(values.targetHeight, HEIGHT_SPRING),
      },
    };
  };

  const picker = useReferencePicker({
    skills,
    bots,
    projects,
    botId: bot.id,
    projectId: bot.projectId,
    text: draft,
    onChangeText: (text) => keepDraft(text, files),
  });
  const dockStyle = useDockStyle();
  const popover = useCssVariable("--popover");
  const foreground = useCssVariable("--foreground");
  const botServer = useBotServer(bot.id);
  const sentForeground = useCssVariable("--bubble-sent-foreground");
  const text = draft.trim();
  const hasContent = text !== "" || files.length > 0;
  const stops = working && !hasContent;
  const empty = !stops && !hasContent;
  // The server of the bot cannot take a message or a stop while it is offline.
  const sendDisabled = empty || botServer.offline;

  let placeholder = replying ? "Reply" : `Message ${bot.name}`;
  if (files.length > 0) {
    placeholder = "Add a message, or hit send";
  }

  if (botServer.offline) {
    placeholder = `${botServer.name} is offline`;
  }

  // The back button of Android hides the keyboard but keeps the focus.
  useMountEffect(() => {
    const hidden = KeyboardEvents.addListener("keyboardDidHide", () => field.current?.blur());

    return () => hidden.remove();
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
    field.current?.reset();
    keepDraft("", []);
    setTooLarge(false);
  };

  return (
    <View>
      <View pointerEvents="box-none" className="absolute right-0 bottom-full left-0 mb-2">
        <ReferencePicker picker={picker} />
      </View>
      {picker.open && <PickerOpen onChange={onPickerOpenChange} />}
      {/* Without glass, the surface is the solid surface of the cards above it. */}
      <GlassSurface
        className=""
        radius={SURFACE_RADIUS}
        fallbackStyle={{ backgroundColor: popover, ...dockStyle }}
        layout={growUpward}
      >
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
          {/* The field keeps its place in the tree in both layouts, so it keeps the focus and the draft. */}
          <View
            style={
              wraps
                ? {
                    paddingHorizontal: 14,
                    paddingTop: 11,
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
              onPasteImages={(uris) => void pasteImages(uris)}
              placeholder={placeholder}
              editable={!botServer.offline}
              fontSize={FONT_SIZE}
              lineHeight={LINE_HEIGHT}
              minHeight={LINE_HEIGHT}
              maxHeight={MAX_FIELD_HEIGHT}
              onTextHeightChange={(height) => {
                // A second line moves the buttons under the field, so the text gets the full width.
                if (height > LINE_HEIGHT * 1.5) {
                  setWraps(true);
                }
              }}
            />
          </View>
        </Pressable>
      </GlassSurface>
      <View
        className="absolute size-8"
        style={{ right: SURFACE_BORDER + BUTTON_INSET, bottom: SURFACE_BORDER + BUTTON_INSET }}
      >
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
              className={`size-8 items-center justify-center rounded-full bg-bubble-sent ${sendDisabled ? "opacity-50" : ""}`}
              style={{
                transform: [{ scale: pressed ? 0.97 : 1 }],
                transitionProperty: "transform",
                transitionDuration: 120,
                transitionTimingFunction: "ease-out",
              }}
            >
              {stops ? (
                <View className="size-3 rounded-[2px] bg-bubble-sent-foreground" />
              ) : (
                <ArrowUp size={18} color={sentForeground} />
              )}
            </Animated.View>
          )}
        </Pressable>
      </View>
      {/**
       * The menu lies next to the surface, not in it. In the glass, iOS can grow the menu out of
       * the whole field, and in the pressable, a tap on the button also focuses the field.
       */}
      <View
        pointerEvents={botServer.offline ? "none" : "auto"}
        className={`absolute ${botServer.offline ? "opacity-50" : ""}`}
        style={{ left: SURFACE_BORDER, bottom: SURFACE_BORDER }}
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
            // The menu of iOS takes a tap only on this view, so the view is as large as a touch target.
            className="size-11 items-center justify-center"
          >
            {/* A plain mark on the glass, as the "+" of the system's message fields. */}
            <Plus size={24} strokeWidth={1.75} color={foreground} />
          </View>
        </NativeMenu>
      </View>
    </View>
  );
}
