import type { ComponentProps } from "react";
import { View } from "react-native";

import { Text, TextInput } from "@/components/ui/text";
import { useCssVariable } from "@/hooks/use-css-variable";

/**
 * The folder of a project on one server: the name of the server over a field for the path. A red
 * ring marks a folder that the server rejected, and `error` says why under the field. A server that
 * cannot take a folder, such as an offline one, has a dim field that does not take text.
 */
export function FolderField({
  serverName,
  offline = false,
  disabled = false,
  invalid = false,
  error,
  ...props
}: ComponentProps<typeof TextInput> & {
  serverName: string;
  offline?: boolean;
  disabled?: boolean;
  invalid?: boolean;
  error?: string | undefined;
}) {
  const mutedForeground = useCssVariable("--muted-foreground");
  const destructive = useCssVariable("--destructive");
  // A path is mono, but the placeholder is a sentence, so it keeps the font of the app.
  const font = props.value === undefined || props.value === "" ? "" : "font-mono";

  return (
    <View className="gap-1.5">
      <Text className="px-1 text-[13px] text-foreground">
        {serverName}
        {offline && <Text className="text-muted-foreground"> offline</Text>}
      </Text>
      <TextInput
        placeholderTextColor={mutedForeground}
        accessibilityLabel={`Folder on ${serverName}`}
        autoCapitalize="none"
        autoCorrect={false}
        editable={!disabled}
        {...props}
        className={`h-11 rounded-xl bg-muted ${font} text-[13.5px] text-foreground ${disabled ? "opacity-50" : ""}`}
        // Android ignores the padding classes on a text field, so the padding is a style.
        style={{
          paddingHorizontal: 12,
          borderWidth: 1,
          borderColor: invalid ? destructive : "transparent",
        }}
      />
      {error !== undefined && (
        <Text accessibilityRole="alert" className="px-1 text-[12.5px] text-destructive">
          {error}
        </Text>
      )}
    </View>
  );
}
