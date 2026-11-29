import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import { Check, Copy } from "lucide-react-native";
import { useEffect, useState, type ReactNode } from "react";
import { Pressable, ScrollView, Text as ReactNativeText, useColorScheme, View } from "react-native";

import { useCssVariable } from "@/hooks/use-css-variable";
import { translucent } from "@/utils/translucent";
import { MONO_FAMILY, Text } from "@/components/ui/text";

/** Holds a block of code, with the parts of the code block of the web client. */
function CodeBlock({ children }: { children: ReactNode }) {
  const input = useCssVariable("--input");
  const dark = useColorScheme() === "dark";

  return (
    <View
      className="overflow-hidden rounded-lg border border-input"
      // A light block has no fill, as in the web client.
      style={{ backgroundColor: dark ? translucent(input, 0.3) : "transparent" }}
    >
      {children}
    </View>
  );
}

/** The row above the code: its title and its actions. */
function CodeBlockHeader({ children }: { children: ReactNode }) {
  return <View className="flex-row items-center gap-2 px-3 pt-3">{children}</View>;
}

/** Names the code, for example with its language. */
function CodeBlockTitle({ children }: { children: string }) {
  return (
    <Text numberOfLines={1} className="shrink text-sm font-medium text-foreground">
      {children}
    </Text>
  );
}

/** Holds the buttons of the header, at its end. */
function CodeBlockActions({ children }: { children: ReactNode }) {
  return <View className="-my-1 -mr-1.5 ml-auto flex-row items-center gap-1">{children}</View>;
}

/** Copies the code. A check mark shows for two seconds after a copy. */
function CodeBlockCopyButton({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  const mutedForeground = useCssVariable("--muted-foreground");
  const Icon = copied ? Check : Copy;

  useEffect(() => {
    if (!copied) {
      return;
    }

    const timeout = setTimeout(() => setCopied(false), 2000);

    return () => clearTimeout(timeout);
  }, [copied]);

  const copy = async () => {
    void Haptics.selectionAsync();
    await Clipboard.setStringAsync(value);
    setCopied(true);
  };

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={copied ? "Copied" : "Copy"}
      onPress={() => void copy()}
      hitSlop={10}
      className="size-6 items-center justify-center rounded-md active:bg-accent"
    >
      <Icon size={14} color={mutedForeground} />
    </Pressable>
  );
}

/** Shows the code. A long line does not wrap: the code scrolls sideways. */
function CodeBlockContent({ children }: { children: ReactNode }) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      // A sideways scroll view grows to fill a list item. This one is as high as its code.
      className="grow-0"
      contentContainerClassName="px-3 pt-2 pb-3"
    >
      <ReactNativeText
        className="text-[13px] leading-[21px] text-foreground"
        style={{ fontFamily: MONO_FAMILY }}
      >
        {children}
      </ReactNativeText>
    </ScrollView>
  );
}

export {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockTitle,
};
