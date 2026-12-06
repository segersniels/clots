import { useState } from "react";
import { Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Text, TextInput } from "@/components/ui/text";
import { useCssVariable } from "@/hooks/use-css-variable";

/**
 * A text box with a send button over the keyboard, for a reply in a thread or a comment on the pull
 * request. It sends at once, and keeps the text when GitHub refuses it, with GitHub's reason under
 * the box.
 */
export function ReplyBar({
  placeholder = "Reply…",
  sendLabel = "Reply",
  autoFocus = true,
  onSend,
  onCancel,
}: {
  placeholder?: string;
  sendLabel?: string;
  autoFocus?: boolean;
  onSend: (body: string) => Promise<void>;
  /** Closes the bar when the keyboard goes away with an empty box. */
  onCancel?: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mutedForeground = useCssVariable("--muted-foreground");
  const ready = !sending && body.trim() !== "";

  const send = async () => {
    setSending(true);
    setError(null);

    try {
      await onSend(body.trim());
      setBody("");
    } catch (cause) {
      setError((cause as Error).message);
    }

    setSending(false);
  };

  return (
    <View
      className="gap-1 border-t border-border bg-popover px-3 pt-2"
      // The sticky view that holds the bar gives this room back over the keyboard, which covers the home indicator.
      style={{ paddingBottom: insets.bottom + 12 }}
    >
      <View className="flex-row items-end gap-2">
        <TextInput
          autoFocus={autoFocus}
          multiline
          value={body}
          onChangeText={setBody}
          onBlur={() => body.trim() === "" && onCancel?.()}
          placeholder={placeholder}
          placeholderTextColor={mutedForeground}
          accessibilityLabel={placeholder}
          className="flex-1 rounded-[10px] border border-input text-[15px] text-foreground"
          // Android ignores the padding classes on a text field, so the padding is a style.
          style={{ minHeight: 36, maxHeight: 120, paddingHorizontal: 10, paddingVertical: 8 }}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: !ready }}
          disabled={!ready}
          onPress={() => void send()}
          className={`h-9 justify-center rounded-lg bg-primary px-3 active:opacity-80 ${ready ? "" : "opacity-50"}`}
        >
          <Text className="text-[13px] font-medium text-primary-foreground">{sendLabel}</Text>
        </Pressable>
      </View>
      {error !== null && <Text className="px-1 text-xs text-destructive">{error}</Text>}
    </View>
  );
}
