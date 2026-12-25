import { GlassView, isLiquidGlassAvailable } from "expo-glass-effect";
import { usePreventRemove, useNavigation, useRouter } from "expo-router";
import { Box, Plus, type LucideIcon } from "lucide-react-native";
// oxlint-disable-next-line no-restricted-imports -- The discard guard must be off in a render before the sheet closes, and a hook cannot mount a component for that.
import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import {
  ActionSheetIOS,
  Alert,
  Pressable,
  StyleSheet,
  View,
  type AccessibilityState,
} from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import Animated from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { GlassSurface } from "@/components/ui/glass-surface";
import { ReferenceField, type ReferenceFieldHandle } from "@/components/ui/reference-field";
import { MONO_FAMILY, Text, TextInput } from "@/components/ui/text";
import { useCssVariable } from "@/hooks/use-css-variable";
import { useMountEffect } from "@/hooks/use-mount-effect";
import { useReduceTransparency } from "@/hooks/use-reduce-transparency";
import { translucent } from "@/utils/translucent";

/**
 * The options of a route that opens as a sheet over the screen under it. A swipe down or a tap on
 * the dimmed screen closes it. The layout gives the sheet its color, so the content of a sheet has
 * no fill of its own. The sheet of iOS keeps its own corners, which follow the corners of the
 * screen. The sheet of Android has square corners unless it gets a radius.
 */
export const SHEET_OPTIONS = {
  presentation: "formSheet",
  headerShown: false,
  sheetGrabberVisible: true,
  ...(process.env.EXPO_OS === "ios" ? {} : { sheetCornerRadius: 28 }),
} as const;

/**
 * The options of a route that holds a form. On iOS it is a sheet that asks before a swipe closes it
 * with changes. The sheet of Android cannot stop a swipe, so there the form is a full screen that
 * the back button closes, and the back button can ask.
 */
export const FORM_SHEET_OPTIONS =
  process.env.EXPO_OS === "ios"
    ? SHEET_OPTIONS
    : ({ presentation: "modal", headerShown: false } as const);

/**
 * Closes the sheet when it mounts. A form shows it after its guard is off, so the guard does not
 * ask about changes that are saved.
 */
export function SheetClose() {
  const router = useRouter();

  useMountEffect(() => router.back());

  return null;
}

/**
 * Asks before a sheet with changes that are not saved closes. The operator closes a sheet with a
 * swipe, so a wrong swipe must not lose the text of a form.
 */
export function useDiscardGuard(hasChanges: boolean) {
  const navigation = useNavigation();
  const [discarded, setDiscarded] = useState<Parameters<typeof navigation.dispatch>[0]>();

  // The guard must be off before the sheet closes, or it asks again.
  useEffect(() => {
    if (discarded !== undefined) {
      navigation.dispatch(discarded);
    }
  }, [discarded, navigation]);

  usePreventRemove(hasChanges && discarded === undefined, ({ data }) => {
    const discard = () => setDiscarded(data.action);

    if (process.env.EXPO_OS === "ios") {
      ActionSheetIOS.showActionSheetWithOptions(
        {
          options: ["Discard changes", "Keep editing"],
          destructiveButtonIndex: 0,
          cancelButtonIndex: 1,
        },
        (chosen) => chosen === 0 && discard(),
      );

      return;
    }

    Alert.alert("Discard changes?", undefined, [
      { text: "Keep editing", style: "cancel" },
      { text: "Discard changes", style: "destructive", onPress: discard },
    ]);
  });
}

/** Holds a sheet, with the parts that every sheet of the app shares. A `form` uses the options of a form route. */
function Sheet({ form = false, children }: { form?: boolean; children: ReactNode }) {
  const insets = useSafeAreaInsets();
  // The form of Android is a full screen with no header, so it starts under the status bar.
  const paddingTop = form && process.env.EXPO_OS !== "ios" ? insets.top : 0;

  return (
    <View className="flex-1" style={{ paddingTop }}>
      {children}
    </View>
  );
}

/** Takes the room of a control and shows nothing. It gives its room to the title when the text is large. */
function Spacer({ children }: { children: ReactNode }) {
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      className="shrink overflow-hidden opacity-0"
    >
      {children}
    </View>
  );
}

/**
 * The row under the grabber: a title, with room for one control at each side. An empty side takes
 * the room of the control at the other side, so the title stays in the middle. With large text, the
 * empty side gives its room away, and the title and the control keep their width. With a control
 * at each side, the title stands in the middle of the sheet, and the controls can have any width.
 */
function SheetHeader({
  left,
  right,
  children,
}: {
  left?: ReactNode;
  right?: ReactNode;
  children?: ReactNode;
}) {
  if (left !== undefined && right !== undefined) {
    return (
      <View className="mt-4 min-h-11 flex-row items-center justify-between gap-2 px-5">
        <View pointerEvents="none" className="absolute inset-0 items-center justify-center">
          {children}
        </View>
        {left}
        {right}
      </View>
    );
  }

  return (
    <View className="mt-4 min-h-11 flex-row items-center gap-2 px-5">
      {left ?? <Spacer>{right}</Spacer>}
      <View className="grow items-center">{children}</View>
      {right ?? <Spacer>{left}</Spacer>}
    </View>
  );
}

/** Names the sheet. */
function SheetTitle({ children }: { children: string }) {
  return (
    <Text numberOfLines={1} className="shrink text-[17px] font-semibold text-foreground">
      {children}
    </Text>
  );
}

/**
 * A control of a sheet header that is not its action, such as "Back". It has the glass of the
 * header buttons of iOS 26, so the controls of a sheet look like the ones of a screen.
 */
function SheetControl({
  accessibilityLabel,
  className,
  onPress,
  children,
}: {
  accessibilityLabel?: string;
  /** Gives the control its shape and its layout, such as a circle or a pill with a label. */
  className: string;
  onPress: () => void;
  children: ReactNode;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      hitSlop={8}
      pressRetentionOffset={12}
    >
      {({ pressed }) => (
        <Animated.View
          style={{
            transform: [{ scale: pressed ? 0.97 : 1 }],
            transitionProperty: "transform",
            transitionDuration: 100,
            transitionTimingFunction: "ease-out",
          }}
        >
          <GlassSurface className={className}>{children}</GlassSurface>
        </Animated.View>
      )}
    </Pressable>
  );
}

/** The one action of a sheet, such as "Save". It answers the press at once by a small scale. */
function SheetAction({
  children,
  disabled = false,
  onPress,
}: {
  children: string;
  disabled?: boolean;
  onPress: () => void;
}) {
  const primary = useCssVariable("--primary");
  const reduceTransparency = useReduceTransparency();
  // On iOS 26, an action that the operator can press is glass with the primary color as its tint.
  const glass = isLiquidGlassAvailable() && !reduceTransparency && !disabled;
  const fill = disabled ? "bg-muted" : "bg-primary";

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      pressRetentionOffset={12}
    >
      {({ pressed }) => (
        <Animated.View
          className={`min-h-11 justify-center overflow-hidden rounded-full px-4 ${glass ? "" : fill}`}
          style={{
            transform: [{ scale: pressed ? 0.97 : 1 }],
            transitionProperty: "transform",
            transitionDuration: 100,
            transitionTimingFunction: "ease-out",
          }}
        >
          {glass && (
            <GlassView
              glassEffectStyle="regular"
              tintColor={primary}
              style={[StyleSheet.absoluteFill, { borderRadius: 999 }]}
            />
          )}
          <Text
            numberOfLines={1}
            className={`text-[15px] font-medium ${disabled ? "text-muted-foreground" : "text-primary-foreground"}`}
          >
            {children}
          </Text>
        </Animated.View>
      )}
    </Pressable>
  );
}

/**
 * The content of a sheet under its header. The whole content is one scroll view that keeps the
 * caret above the keyboard, so no field scrolls inside itself.
 */
function SheetBody({
  keyboardRoom = 16,
  children,
}: {
  /** The room that stays between the caret and the keyboard, such as the room of an open picker. */
  keyboardRoom?: number;
  children: ReactNode;
}) {
  const insets = useSafeAreaInsets();

  return (
    <KeyboardAwareScrollView
      bottomOffset={keyboardRoom}
      keyboardShouldPersistTaps="handled"
      contentContainerClassName="gap-5 px-5 pt-2"
      contentContainerStyle={{ paddingBottom: insets.bottom + 16 }}
    >
      {children}
    </KeyboardAwareScrollView>
  );
}

/** One field or section of a sheet: its label, with room for one action at the end of the label, and the content under it. */
function SheetField({
  label,
  action,
  children,
}: {
  label: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <View className="gap-1.5">
      <View className="min-h-7 flex-row items-center justify-between px-1">
        <Text className="text-base text-muted-foreground">{label}</Text>
        {action}
      </View>
      {children}
    </View>
  );
}

/** Adds an item to the section, from the end of its label. */
function SheetAddAction({
  accessibilityLabel,
  onPress,
}: {
  accessibilityLabel: string;
  onPress: () => void;
}) {
  const mutedForeground = useCssVariable("--muted-foreground");

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      // The label row is lower than a touch target, so the touch area reaches past the icon.
      hitSlop={13}
      className="active:opacity-70"
    >
      <Plus size={18} color={mutedForeground} />
    </Pressable>
  );
}

/** A text field of one line. With an icon, the text starts after it. */
function SheetInput({
  icon: Icon,
  iconColor,
  ...props
}: ComponentProps<typeof TextInput> & { icon?: LucideIcon; iconColor?: string }) {
  const muted = useCssVariable("--muted");
  const mutedForeground = useCssVariable("--muted-foreground");

  return (
    <View
      className="min-h-11 flex-row items-center rounded-xl"
      style={{ backgroundColor: translucent(muted, 0.6) }}
    >
      {Icon !== undefined && (
        <View className="absolute left-3.5">
          <Icon size={16} color={iconColor ?? mutedForeground} />
        </View>
      )}
      <TextInput
        placeholderTextColor={mutedForeground}
        {...props}
        className="flex-1 text-[15px] text-foreground"
        // Android ignores the padding classes on a text field, so the padding is a style.
        style={{ paddingLeft: Icon === undefined ? 14 : 40, paddingRight: 14, paddingVertical: 10 }}
      />
    </View>
  );
}

/** The line height and the vertical padding of the text field of more lines, which its chip version shares. */
const REFERENCE_AREA = { lineHeight: 22, paddingVertical: 12 };

/**
 * A text field of more lines. It grows with its text, and the sheet scrolls. With `maxHeight`, it
 * stops there and scrolls its own text.
 */
function SheetTextArea({
  mono = false,
  minHeight,
  maxHeight,
  ...props
}: ComponentProps<typeof TextInput> & { mono?: boolean; minHeight?: number; maxHeight?: number }) {
  const muted = useCssVariable("--muted");
  const mutedForeground = useCssVariable("--muted-foreground");

  return (
    <TextInput
      multiline
      scrollEnabled={maxHeight !== undefined}
      textAlignVertical="top"
      placeholderTextColor={mutedForeground}
      {...props}
      className={`rounded-xl text-foreground ${mono ? "text-sm" : "text-[15px]"}`}
      style={[
        // Android ignores the padding classes on a text field, so the padding is a style.
        {
          backgroundColor: translucent(muted, 0.6),
          paddingHorizontal: 14,
          paddingVertical: 12,
          lineHeight: 22,
          minHeight,
          maxHeight,
        },
        mono && { fontFamily: MONO_FAMILY, fontVariationSettings: undefined },
      ]}
    />
  );
}

/**
 * A text field of more lines that draws the skills and the bots in its text as chips. It grows
 * and scrolls as the plain text field of more lines does.
 */
function SheetReferenceArea({
  minHeight = REFERENCE_AREA.lineHeight,
  maxHeight,
  ...props
}: Omit<ComponentProps<typeof ReferenceField>, "ref" | "fontSize" | "lineHeight" | "minHeight"> & {
  minHeight?: number;
}) {
  const muted = useCssVariable("--muted");
  const field = useRef<ReferenceFieldHandle>(null);
  const padding = 2 * REFERENCE_AREA.paddingVertical;

  return (
    // A press on the padding starts the text too. In a field that scrolls, the end of a drag would count as a press.
    <Pressable
      accessible={false}
      disabled={maxHeight !== undefined}
      onPress={() => field.current?.focus()}
      className="rounded-xl"
      style={{
        backgroundColor: translucent(muted, 0.6),
        paddingHorizontal: 14,
        paddingVertical: REFERENCE_AREA.paddingVertical,
      }}
    >
      <ReferenceField
        ref={field}
        {...props}
        fontSize={15}
        lineHeight={REFERENCE_AREA.lineHeight}
        minHeight={Math.max(minHeight - padding, REFERENCE_AREA.lineHeight)}
        {...(maxHeight !== undefined && { maxHeight: maxHeight - padding })}
      />
    </Pressable>
  );
}

/** A note under a field about a skill, in the color of the skills. */
function SheetNotice({ children }: { children: ReactNode }) {
  const skill = useCssVariable("--skill");

  return (
    <View
      className="flex-row items-center gap-2 rounded-[10px] px-3 py-2"
      style={{ backgroundColor: translucent(skill, 0.08) }}
    >
      <Box size={15} color={skill} />
      <Text className="flex-1 text-sm text-skill">{children}</Text>
    </View>
  );
}

/** The action that deletes what the sheet edits. It stands last in the body, in line with the labels. */
function SheetDestructive({ children, onPress }: { children: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      className="mt-2 min-h-11 justify-center self-start px-1 active:opacity-70"
    >
      <Text className="text-[15px] font-medium text-destructive">{children}</Text>
    </Pressable>
  );
}

/**
 * Holds the rows of a sheet with no header, which is as high as its rows. The text of a row starts
 * 16 from the edge of the sheet.
 */
function SheetRows({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  // The sheet of iOS adds the room for the home bar itself.
  const paddingBottom = process.env.EXPO_OS === "ios" ? 12 : insets.bottom + 6;

  return (
    <View className="px-2.5 pt-6" style={{ paddingBottom }}>
      {children}
    </View>
  );
}

/** One row of a row sheet: an icon, a label, and a value or a control at its end. A row with `onPress` answers a press. */
function SheetRow({
  children,
  onPress,
  accessibilityState,
}: {
  children: ReactNode;
  onPress?: () => void;
  accessibilityState?: AccessibilityState;
}) {
  return (
    <Pressable
      accessibilityRole={onPress === undefined ? "none" : "button"}
      accessibilityState={accessibilityState}
      disabled={onPress === undefined}
      onPress={onPress}
      className="min-h-11 flex-row items-center gap-2.5 rounded-xl px-2.5 active:bg-muted"
    >
      {children}
    </Pressable>
  );
}

/** Names a row. */
function SheetRowLabel({ children }: { children: string }) {
  return <Text className="text-base text-foreground">{children}</Text>;
}

/** The value at the end of a row, muted unless `className` gives it a color. A long value loses its end. */
function SheetRowValue({
  className = "text-muted-foreground",
  children,
}: {
  className?: string;
  children: string;
}) {
  return (
    <Text numberOfLines={1} className={`ml-auto shrink text-base tabular-nums ${className}`}>
      {children}
    </Text>
  );
}

export {
  Sheet,
  SheetAction,
  SheetAddAction,
  SheetBody,
  SheetControl,
  SheetDestructive,
  SheetField,
  SheetHeader,
  SheetInput,
  SheetNotice,
  SheetReferenceArea,
  SheetRow,
  SheetRowLabel,
  SheetRowValue,
  SheetRows,
  SheetTextArea,
  SheetTitle,
};
