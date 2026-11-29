import { ATTACHMENTS_PATH, type Message } from "@clots/contracts";
import * as WebBrowser from "expo-web-browser";
import { Pressable, View } from "react-native";
import { ImageAttachment } from "@/components/media";
import { Text } from "@/components/ui/text";

/**
 * Shows the files of a message: an image as a picture, another file as a card that opens it. The
 * operator's files sit on the right. The images that a bot opened sit in a row on the bot's side.
 */
export function MessageAttachments({ message, origin }: { message: Message; origin: string }) {
  if (message.attachments.length === 0) {
    return null;
  }

  return (
    <View
      className={
        message.role === "trace" ? "flex-row flex-wrap gap-1.5 pt-1.5" : "items-end gap-1.5"
      }
    >
      {message.attachments.map((attachment) => {
        const url = `${origin}${ATTACHMENTS_PATH}/${message.botId}/${attachment.id}`;

        if (attachment.mediaType.startsWith("image/")) {
          return <ImageAttachment key={attachment.id} url={url} name={attachment.name} />;
        }

        return (
          <Pressable
            key={attachment.id}
            accessibilityRole="button"
            onPress={() => void WebBrowser.openBrowserAsync(url)}
            className="rounded-2xl border border-border bg-background px-3.5 py-2.5"
          >
            <Text numberOfLines={1} className="text-sm font-medium text-foreground">
              {attachment.name}
            </Text>
            <Text className="text-xs text-muted-foreground">{attachment.mediaType}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}
