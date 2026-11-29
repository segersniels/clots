import { ChevronRight, type LucideIcon } from "lucide-react-native";
import {
  Canvas,
  Group,
  LinearGradient,
  Paragraph,
  Rect,
  Skia,
  useFonts,
  vec,
} from "@shopify/react-native-skia";
import { createContext, use, useEffect, useMemo, useState, type ReactNode } from "react";
import { Pressable, useColorScheme, View } from "react-native";
import Animated, {
  Easing,
  useDerivedValue,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";

import { useCssVariable } from "@/hooks/use-css-variable";
import { translucent } from "@/utils/translucent";
import { FONT_FAMILY, Text } from "@/components/ui/text";

/** Tells the title of a line that its step runs, so it can show that. */
const RunningContext = createContext(false);

/** Tells the parts of a collapsible whether it is open, and lets the trigger change that. */
const OpenContext = createContext<{ open: boolean; toggle: () => void } | null>(null);

/** The font file of the app, for the title that Skia draws. Skia does not see the fonts that the app loads for its texts. */
const TITLE_FONTS = { [FONT_FAMILY]: [require("../../../assets/fonts/AlloVariable.ttf")] };

/** The line height of `text-sm`. */
const TITLE_LINE_HEIGHT = 20;

/** The width of the band of light, from the title color to the highlight and back: two times the spread of the web shimmer (3ch + 40). */
const SHIMMER_BAND = 122;

/** The end of the band. The band leans 20 degrees, as in the web shimmer. */
const SHIMMER_END = vec(
  SHIMMER_BAND * Math.cos((20 * Math.PI) / 180),
  SHIMMER_BAND * Math.sin((20 * Math.PI) / 180),
);

/** Holds the lines of a trace, with the parts of the trace of the web client. */
function Trace({ children }: { children: ReactNode }) {
  return <View className="gap-2">{children}</View>;
}

/** One line of a trace: an icon and a title. */
function TraceLine({ status, children }: { status?: "running"; children: ReactNode }) {
  return (
    <RunningContext value={status === "running"}>
      <View className="shrink flex-row items-center gap-2">{children}</View>
    </RunningContext>
  );
}

/** Shows the icon of a line, which names the kind of its step. */
function TraceIcon({ icon: Icon }: { icon: LucideIcon }) {
  const mutedForeground = useCssVariable("--muted-foreground");

  return <Icon size={16} color={mutedForeground} />;
}

/**
 * Draws a running title with a band of light that sweeps across its letters, as the shimmer of the
 * web client does. The letters are a Skia paragraph, because a React Native text takes no gradient.
 */
function ShimmerTitle({ children }: { children: string }) {
  const mutedForeground = useCssVariable("--muted-foreground");
  const foreground = useCssVariable("--foreground");
  const dark = useColorScheme() === "dark";
  // The band lights the letters: it fades them on a light screen, and brightens them on a dark one.
  const highlight = dark ? foreground : translucent(mutedForeground, 0.2);
  const [roomWidth, setRoomWidth] = useState<number>();

  const fonts = useFonts(TITLE_FONTS);

  const { paragraph, fullWidth } = useMemo(() => {
    const built = Skia.ParagraphBuilder.Make({ maxLines: 1, ellipsis: "…" }, fonts ?? undefined)
      .pushStyle({
        color: Skia.Color(mutedForeground),
        fontFamilies: [FONT_FAMILY],
        fontSize: 14,
        // Full roundness and the optical size of the font size, as every text of the app has them.
        fontVariations: [
          { axis: "ROND", value: 100 },
          { axis: "opsz", value: 14 },
        ],
      })
      .addText(children)
      .build();

    built.layout(Number.MAX_SAFE_INTEGER);
    // One more than the letters need, so a rounded width does not cut the last letter.
    const fullWidth = Math.ceil(built.getLongestLine()) + 1;
    built.layout(Math.min(fullWidth, roomWidth ?? fullWidth));

    return { paragraph: built, fullWidth };
  }, [children, fonts, mutedForeground, roomWidth]);

  const shownWidth = Math.min(fullWidth, roomWidth ?? fullWidth);
  const sweep = useSharedValue(0);

  useEffect(() => {
    sweep.set(withRepeat(withTiming(1, { duration: 2000, easing: Easing.linear }), -1));
  }, [sweep]);

  // The band starts before the first letter and ends after the last one.
  const transform = useDerivedValue(() => [
    { translateX: -SHIMMER_BAND + sweep.get() * (shownWidth + SHIMMER_BAND) },
  ]);

  return (
    // A title that is wider than its line gets less room, and the paragraph then ends in "…".
    <View
      className="shrink"
      style={{ width: fullWidth }}
      onLayout={(event) => setRoomWidth(event.nativeEvent.layout.width)}
    >
      <Canvas style={{ width: "100%", height: TITLE_LINE_HEIGHT }}>
        <Group layer>
          <Paragraph
            paragraph={paragraph}
            x={0}
            y={(TITLE_LINE_HEIGHT - paragraph.getHeight()) / 2}
            width={shownWidth}
          />
          {/* The gradient paints only where the letters are. */}
          <Rect x={0} y={0} width={shownWidth} height={TITLE_LINE_HEIGHT} blendMode="srcIn">
            <LinearGradient
              start={vec(0, 0)}
              end={SHIMMER_END}
              colors={[mutedForeground, highlight, mutedForeground]}
              transform={transform}
            />
          </Rect>
        </Group>
      </Canvas>
    </View>
  );
}

/** Shows the title of a line. The title of a running step shimmers. */
function TraceTitle({ children }: { children: string }) {
  const running = use(RunningContext);
  const reduceMotion = useReducedMotion();

  if (running && !reduceMotion) {
    return <ShimmerTitle>{children}</ShimmerTitle>;
  }

  return (
    <Text numberOfLines={1} className="shrink text-sm text-muted-foreground">
      {children}
    </Text>
  );
}

/** Holds a line that opens and closes the content under it. */
function TraceCollapsible({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);

  return (
    <OpenContext value={{ open, toggle: () => setOpen(!open) }}>
      <View>{children}</View>
    </OpenContext>
  );
}

/** The line that opens and closes the content, with a chevron that turns down when it is open. */
function TraceCollapsibleTrigger({ children }: { children: ReactNode }) {
  const { open, toggle } = use(OpenContext)!;
  const mutedForeground = useCssVariable("--muted-foreground");

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      onPress={toggle}
      hitSlop={12}
      className="flex-row items-center gap-1 self-start"
    >
      {children}
      <Animated.View
        style={{
          transform: [{ rotate: open ? "90deg" : "0deg" }],
          transitionProperty: "transform",
          transitionDuration: 150,
          transitionTimingFunction: "ease-out",
        }}
      >
        <ChevronRight size={16} color={mutedForeground} />
      </Animated.View>
    </Pressable>
  );
}

/** The content of a collapsible, behind a line at its start. */
function TraceCollapsibleContent({ children }: { children: ReactNode }) {
  const { open } = use(OpenContext)!;
  if (!open) {
    return null;
  }

  return <View className="mt-2 mb-1 ml-[7px] border-l border-border pr-1 pl-4">{children}</View>;
}

export {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceIcon,
  TraceLine,
  TraceTitle,
};
