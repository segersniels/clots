import { splitReferences, type KnownNames } from "@clots/client-runtime";
import { requireNativeView } from "expo";
import { TextInputWrapper } from "expo-paste-input";
// oxlint-disable-next-line no-restricted-imports -- The two effects keep the event count protocol of the native editor, which must see each committed text.
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import type { NativeSyntheticEvent, ViewProps } from "react-native";

import { FONT_FAMILY } from "@/components/ui/text";
import { useCharacterPictures } from "@/hooks/use-character-pictures";
import { useCssVariable } from "@/hooks/use-css-variable";
import type { ReferenceFieldProps, TextSelection } from "@/hooks/use-reference-picker";
import {
  acknowledgeComposerNativeEvent,
  assumeComposerControlledState,
  isComposerNativeEcho,
  pruneAcknowledgedComposerNativeEvents,
  resolveComposerControlledEventCount,
  type ComposerNativeEventSnapshot,
} from "../../../modules/t3-composer-editor/src/composerEditorRevision";
import { SKILL_PICTURE } from "@/utils/skill-picture";

const IOS = process.env.EXPO_OS === "ios";

/** The name of the app font inside its file. The editor of iOS finds a font by this name, not by the name that the app gives it. */
const IOS_FONT_NAME = "AlloVariable-Regular";

/** The most characters of a message. The editor refuses a paste that makes the text longer. */
const MAX_CHARACTERS = 1_000_000;

/** What the editor tells about its text after an edit or a move of the caret. */
interface EditorState {
  readonly value: string;
  readonly selection: TextSelection;
  readonly eventCount: number;
  readonly resetGeneration?: number;
}

type EditorEvent = NativeSyntheticEvent<EditorState>;

/** The commands of the native editor. */
interface NativeEditor {
  focus: () => Promise<void>;
  blur: () => Promise<void>;
}

/** The props of the native editor, which is the composer editor of T3 Code. See `modules/t3-composer-editor`. */
interface NativeEditorProps extends ViewProps {
  readonly ref?: Ref<NativeEditor>;
  readonly controlledDocumentJson: string;
  readonly clipboardFragment: string;
  readonly themeJson: string;
  readonly placeholder: string;
  readonly fontFamily: string;
  readonly fontSize: number;
  readonly lineHeight: number;
  readonly contentInsetVertical: number;
  readonly singleLineCentered?: boolean;
  readonly editable: boolean;
  readonly readOnly: boolean;
  readonly scrollEnabled: boolean;
  readonly autoFocus: boolean;
  readonly autoCorrect: boolean;
  readonly spellCheck: boolean;
  readonly enterBehavior: string;
  readonly submitEnabled?: boolean;
  readonly submitTitle?: string;
  readonly alternateSubmitTitle?: string;
  readonly textPasteThresholdBytes: number;
  readonly maxInputChars: number;
  readonly onComposerChange: (event: EditorEvent) => void;
  readonly onComposerSelectionChange: (event: EditorEvent) => void;
  readonly onComposerPasteImages: (
    event: NativeSyntheticEvent<{ uris: ReadonlyArray<string> }>,
  ) => void;
  readonly onComposerFocus: () => void;
  readonly onComposerBlur: () => void;
  readonly onComposerContentSizeChange: (
    event: NativeSyntheticEvent<{ width: number; height: number }>,
  ) => void;
}

const NativeView = requireNativeView<NativeEditorProps>("T3ComposerEditor");

/**
 * Finds the references of a text that the editor draws as chips: where each one stands in the
 * text, its label and its picture.
 */
function chipTokens(
  value: string,
  known: KnownNames,
  color: string,
  characterPictures: ReadonlyMap<string, string>,
) {
  const tokens = [];
  let offset = 0;

  for (const { text, reference } of splitReferences(value, known)) {
    const start = offset;
    offset += text.length;

    if (reference === null) {
      continue;
    }

    const skill = reference.kind === "skill";
    tokens.push({
      type: skill ? "skill" : "mention",
      source: text,
      start,
      end: offset,
      accent: color,
      label: reference.name,
      detail: "",
      iconUri: skill ? SKILL_PICTURE : (characterPictures.get(reference.name) ?? null),
      // A skill takes the color of the text. A bot keeps its own colors.
      tintsIcon: skill,
    });
  }

  return tokens;
}

/** What a screen can ask of the field. */
export interface ReferenceFieldHandle {
  focus: () => void;
  blur: () => void;
  /**
   * Makes the next text from the screen win over edits of the editor that did not reach the screen
   * yet, such as an autocorrect at the moment of a send.
   */
  reset: () => void;
}

/**
 * A text field of more lines for text that can name a skill or a bot: a message, a routine or the
 * instructions of a bot. The text stays plain, with `/name` for a skill and `@Name` for a bot,
 * which is what the bot reads. The field draws each known reference as the chip that a sent
 * message shows. It takes the field props of the reference picker. It has no padding of its own.
 */
export function ReferenceField({
  ref,
  value,
  onChangeText,
  selection,
  onSelectionChange,
  onFocus,
  onBlur,
  onPasteImages,
  known,
  bots,
  accessibilityLabel,
  placeholder,
  fontSize,
  lineHeight,
  minHeight,
  maxHeight = Infinity,
  singleLine = false,
  editable = true,
  onTextHeightChange,
}: ReferenceFieldProps & {
  ref?: Ref<ReferenceFieldHandle>;
  value: string;
  onChangeText: (text: string) => void;
  /** Takes the images that the operator pastes. Without it, the field takes only text. */
  onPasteImages?: (uris: ReadonlyArray<string>) => void;
  accessibilityLabel?: string;
  placeholder: string;
  fontSize: number;
  lineHeight: number;
  /** The field grows with its text from this height. */
  minHeight: number;
  /** The field stops at this height and scrolls its own text. Without it, the field grows on. */
  maxHeight?: number;
  /** Shows one line in the middle of the field, for the closed message field. */
  singleLine?: boolean;
  editable?: boolean;
  /** Gets the height of the text, up to the four lines that the native editor measures. */
  onTextHeightChange?: (height: number) => void;
}) {
  const [textHeight, setTextHeight] = useState(0);
  // An empty field takes its lowest height at once. The editor tells its new height later, so a field that a send cleared would shrink too late.
  const height = value === "" ? minHeight : Math.min(Math.max(textHeight, minHeight), maxHeight);
  const native = useRef<NativeEditor>(null);
  const foreground = useCssVariable("--foreground");
  const mutedForeground = useCssVariable("--muted-foreground");
  const caretColor = useCssVariable("--bubble-sent");
  const characterPictures = useCharacterPictures(bots);

  /**
   * The editor owns the text while the operator types, and this component owns it for a pick or a
   * send. Each event of the editor has a count. The count tells the editor whether a text from
   * here is its own text that comes back, which it must not apply again, or a new text.
   */
  const latestEventCount = useRef(0);
  const [eventCount, setEventCount] = useState(0);
  const snapshots = useRef<ComposerNativeEventSnapshot[]>([]);
  // The ref drops a late event at once, before the screen draws the reset.
  const latestResetGeneration = useRef(0);
  const [resetGeneration, setResetGeneration] = useState(0);

  useImperativeHandle(ref, () => ({
    // The editor is gone when its screen closes, and then there is nothing to focus.
    focus: () => void native.current?.focus().catch(() => undefined),
    blur: () => void native.current?.blur().catch(() => undefined),
    reset: () => {
      latestResetGeneration.current += 1;
      setResetGeneration(latestResetGeneration.current);
    },
  }));

  const tokens = chipTokens(value, known, foreground, characterPictures);

  // oxlint-disable-next-line react-hooks-js/refs -- The text that goes to the editor must be compared with the last events of the editor before it goes.
  const history = snapshots.current;
  const controlledEventCount = resolveComposerControlledEventCount(
    value,
    selection ?? null,
    eventCount,
    history,
  );
  const acknowledgesLatestEvent = isComposerNativeEcho(
    value,
    selection ?? null,
    eventCount,
    history,
  );
  const isNativeEcho = controlledEventCount === eventCount && acknowledgesLatestEvent;
  const controlledDocumentJson = JSON.stringify({
    value,
    // A text that comes from the screen, such as an example, puts the caret at its end.
    selection: isNativeEcho ? null : (selection ?? { start: value.length, end: value.length }),
    tokensJson: JSON.stringify(tokens),
    mostRecentEventCount: controlledEventCount,
    isNativeEcho,
    resetGeneration,
  });

  useEffect(() => {
    if (acknowledgesLatestEvent) {
      snapshots.current = pruneAcknowledgedComposerNativeEvents(snapshots.current, eventCount);
    }
  }, [acknowledgesLatestEvent, eventCount]);

  useEffect(() => {
    // A newer event of the editor makes this text old, so it does not count as applied.
    if (isNativeEcho || controlledEventCount !== latestEventCount.current) {
      return;
    }

    snapshots.current = assumeComposerControlledState(
      snapshots.current,
      controlledEventCount,
      value,
    );
  }, [value, controlledEventCount, isNativeEcho, controlledDocumentJson]);

  const applyEditorState = (state: EditorState) => {
    const acknowledged = acknowledgeComposerNativeEvent(
      latestEventCount.current,
      state.eventCount,
      latestResetGeneration.current,
      // The editor of Android has no resets, so its events count as current.
      state.resetGeneration ?? latestResetGeneration.current,
    );

    if (acknowledged === null) {
      return;
    }

    latestEventCount.current = acknowledged;
    snapshots.current.push({
      eventCount: acknowledged,
      value: state.value,
      selection: state.selection,
    });

    if (state.value !== value) {
      onChangeText(state.value);
    }

    onSelectionChange(state.selection);
    setEventCount(acknowledged);
  };

  const editor = (
    <NativeView
      ref={native}
      controlledDocumentJson={controlledDocumentJson}
      clipboardFragment=""
      themeJson={JSON.stringify({
        text: foreground,
        placeholder: mutedForeground,
        selection: caretColor,
      })}
      placeholder={placeholder}
      fontFamily={IOS ? IOS_FONT_NAME : FONT_FAMILY}
      fontSize={fontSize}
      lineHeight={lineHeight}
      contentInsetVertical={0}
      editable={editable}
      readOnly={false}
      accessibilityLabel={accessibilityLabel}
      scrollEnabled={!singleLine && maxHeight !== Infinity}
      autoFocus={false}
      autoCorrect
      spellCheck
      enterBehavior="newline"
      textPasteThresholdBytes={0}
      maxInputChars={MAX_CHARACTERS}
      {...(IOS
        ? { submitTitle: "Send", alternateSubmitTitle: "Send" }
        : { singleLineCentered: singleLine, submitEnabled: false })}
      style={{ height }}
      onComposerChange={(event) => applyEditorState(event.nativeEvent)}
      onComposerSelectionChange={(event) => applyEditorState(event.nativeEvent)}
      onComposerPasteImages={(event) => onPasteImages?.(event.nativeEvent.uris)}
      onComposerFocus={onFocus}
      onComposerBlur={onBlur}
      onComposerContentSizeChange={(event) => {
        setTextHeight(event.nativeEvent.height);
        onTextHeightChange?.(event.nativeEvent.height);
      }}
    />
  );

  // The editor of iOS takes a pasted image itself.
  if (IOS || onPasteImages === undefined) {
    return editor;
  }

  return (
    <TextInputWrapper
      onPaste={(pasted) => {
        if (pasted.type === "images") {
          onPasteImages(pasted.uris);
        }
      }}
    >
      {editor}
    </TextInputWrapper>
  );
}
