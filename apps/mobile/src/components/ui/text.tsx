import type { ComponentRef, Ref } from "react";
import {
  Platform,
  StyleSheet,
  Text as ReactNativeText,
  TextInput as ReactNativeTextInput,
  type StyleProp,
  type TextInputProps,
  type TextProps,
  type TextStyle,
} from "react-native";

/** The family name of the font of the app, as the app config and the font loader register it. */
export const FONT_FAMILY = "Allo";

/**
 * The app font at the medium weight, as a font of its own. The markdown view cannot set the weight
 * of a chip, and on iOS it finds only the regular weight in the variable font.
 */
export const MEDIUM_FONT_FAMILY = "Allo Medium";

/** The app font at the weight of a heading, as a font of its own for the markdown view on iOS. */
export const SEMIBOLD_FONT_FAMILY = "Allo SemiBold";

/** The app font at the bold weight, as a font of its own for the markdown view on iOS. */
export const BOLD_FONT_FAMILY = "Allo Bold";

/** The font of code. The web client uses the monospace font of the system too. */
export const MONO_FAMILY = Platform.select({ ios: "Menlo", default: "monospace" });

/** The weight of each Tailwind weight class that the app uses. */
const CLASS_WEIGHTS: Record<string, number> = {
  "font-normal": 400,
  "font-medium": 500,
  "font-semibold": 600,
  "font-bold": 700,
};

/** The font size of each Tailwind size class that the app uses, at 16 for one rem. */
const CLASS_SIZES: Record<string, number> = {
  "text-xs": 12,
  "text-sm": 14,
  "text-base": 16,
  "text-lg": 18,
};

/** Matches a size class with its own value, such as `text-[13px]`. */
const SIZE_CLASS = /^text-\[([\d.]+)px\]$/;

/** The font size of a React Native text that sets none. */
const DEFAULT_SIZE = 14;

/**
 * Builds the font style of a text: Allo at the optical size of its font size, as the web client
 * draws it. The font file has the full roundness of the web client built in. The optical size has
 * no style prop of its own, and a text that sets one axis of the font must set the weight axis
 * too, or the weight falls back to regular.
 */
export function fontOf(weight = 400, size = DEFAULT_SIZE) {
  // The optical size axis of Allo goes from 9 to 32.
  const opticalSize = Math.min(Math.max(size, 9), 32);

  return {
    fontFamily: FONT_FAMILY,
    fontVariationSettings: `'wght' ${weight}, 'opsz' ${opticalSize}`,
  };
}

/** Finds the font that the classes or the style of a text ask for: the code font, or Allo at their weight and size. */
function fontOfText(className: string | undefined, style: StyleProp<TextStyle>) {
  const { fontWeight, fontSize } = StyleSheet.flatten(style) ?? {};
  const classNames = className?.split(/\s+/) ?? [];

  // The family of the app in the style wins over a class, so a code text gets its font here.
  if (classNames.includes("font-mono")) {
    return { fontFamily: MONO_FAMILY };
  }

  const weightClass = classNames.findLast((name) => name in CLASS_WEIGHTS);
  const classWeight = weightClass === undefined ? undefined : CLASS_WEIGHTS[weightClass];
  const styleWeight = Number(fontWeight);

  const sizeClass = classNames.findLast((name) => name in CLASS_SIZES || SIZE_CLASS.test(name));
  const ownSize = sizeClass === undefined ? undefined : SIZE_CLASS.exec(sizeClass)?.[1];
  const classSize = ownSize === undefined ? CLASS_SIZES[sizeClass ?? ""] : Number(ownSize);

  return fontOf(Number.isNaN(styleWeight) ? classWeight : styleWeight, fontSize ?? classSize);
}

/** Shows text in the font of the app. Use it in place of the React Native text. */
export function Text({ style, ...props }: TextProps) {
  return <ReactNativeText {...props} style={[fontOfText(props.className, style), style]} />;
}

/** Takes text in the font of the app. Use it in place of the React Native text field. */
export function TextInput({
  style,
  ...props
}: TextInputProps & { ref?: Ref<ComponentRef<typeof ReactNativeTextInput>> }) {
  return <ReactNativeTextInput {...props} style={[fontOfText(props.className, style), style]} />;
}
