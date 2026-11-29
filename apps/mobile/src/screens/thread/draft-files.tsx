import { formatSize } from "@clots/client-runtime";
import { Image } from "expo-image";
import { FileText, X } from "lucide-react-native";
import { Pressable, ScrollView, View } from "react-native";

import { Text } from "@/components/ui/text";
import { useCssVariable } from "@/hooks/use-css-variable";

/** A file of the draft, as a picker of the platform gives it. */
export interface DraftFile {
  readonly uri: string;
  readonly name: string;
  readonly mediaType: string;
  readonly size: number;
}

/** Reads a file of the draft as base64, which is how a file travels in a message to the server. */
export async function readAsBase64(file: DraftFile) {
  const response = await fetch(file.uri);
  const blob = await response.blob();

  // React Native reads a blob only as a data address, which has the base64 after its comma.
  const address = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

  return address.slice(address.indexOf(",") + 1);
}

/** Lists the files of the draft in one row that scrolls. Each file shows what it is, and a button that takes it out. */
export function DraftFiles({
  files,
  onRemove,
}: {
  files: ReadonlyArray<DraftFile>;
  onRemove: (file: DraftFile) => void;
}) {
  const mutedForeground = useCssVariable("--muted-foreground");

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      // The row follows the round corners of the surface while it scrolls.
      className="overflow-hidden rounded-t-[19px]"
      contentContainerClassName="gap-2 px-2 pt-2"
    >
      {files.map((file) => (
        <View
          key={file.uri}
          className="h-12 flex-row items-center gap-2 rounded-xl bg-muted pr-1 pl-1.5"
        >
          {file.mediaType.startsWith("image/") ? (
            <Image
              source={{ uri: file.uri }}
              contentFit="cover"
              style={{ width: 36, height: 36, borderRadius: 8 }}
            />
          ) : (
            <View className="size-9 items-center justify-center">
              <FileText size={18} color={mutedForeground} />
            </View>
          )}
          <View className="max-w-36">
            <Text numberOfLines={1} className="text-sm text-foreground">
              {file.name}
            </Text>
            <Text className="text-xs text-muted-foreground">{formatSize(file.size)}</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Remove ${file.name}`}
            onPress={() => onRemove(file)}
            hitSlop={8}
            className="size-7 items-center justify-center active:opacity-70"
          >
            <X size={14} color={mutedForeground} />
          </Pressable>
        </View>
      ))}
    </ScrollView>
  );
}
