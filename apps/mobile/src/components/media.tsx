import { Image } from "expo-image";
import { useVideoPlayer, VideoView } from "expo-video";
import { useState } from "react";
import { Linking, Pressable, View } from "react-native";

/** The frame of a picture or a video in the thread, as in the web client. */
const FRAME = "overflow-hidden rounded-2xl border border-border bg-muted";

/** The height of the frame. A fixed height keeps the thread still while the file loads. */
const FRAME_HEIGHT = 224;

/** Shows an image of the thread. A press opens the image. */
export function ImageAttachment({ url, name }: { url: string; name: string }) {
  // The frame is a square until the image tells its shape.
  const [aspectRatio, setAspectRatio] = useState(1);

  return (
    <Pressable
      accessibilityRole="imagebutton"
      accessibilityLabel={`Open ${name}`}
      onPress={() => void Linking.openURL(url)}
      className={FRAME}
      style={{ height: FRAME_HEIGHT, aspectRatio, minWidth: 96, maxWidth: "100%" }}
    >
      <Image
        source={url}
        contentFit="contain"
        onLoad={({ source }) => setAspectRatio(source.width / source.height)}
        style={{ flex: 1 }}
      />
    </Pressable>
  );
}

/** Shows a video of the thread, with the controls of the platform. */
export function VideoAttachment({ url, name }: { url: string; name: string }) {
  const player = useVideoPlayer(url);

  return (
    <View
      accessibilityLabel={name}
      className={FRAME}
      style={{ height: FRAME_HEIGHT, aspectRatio: 16 / 9, maxWidth: "100%" }}
    >
      <VideoView player={player} nativeControls contentFit="contain" style={{ flex: 1 }} />
    </View>
  );
}
