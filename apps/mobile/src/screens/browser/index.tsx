import { BROWSER_STREAM_PATH, type BotSummary } from "@clots/contracts";
import { Image } from "expo-image";
import { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, View, type GestureResponderEvent } from "react-native";

import type { Server } from "@/utils/server";
import { Text } from "@/components/ui/text";

/** The frame rate of the view. The page is small on a phone, so a low rate saves data. */
const FRAMES_PER_SECOND = 5;

/** How long the view waits before it opens the stream again after a drop. */
const RECONNECT_DELAY_MS = 3000;

/** The shape of the normal screen (1280 × 800), for the time before the first frame. */
const NORMAL_SCREEN_RATIO = 1280 / 800;

/** Turns the bytes of a picture into base64, which an image source can hold. */
function toBase64(bytes: ArrayBuffer) {
  const view = new Uint8Array(bytes);
  let binary = "";

  // A single call with all bytes can exceed the argument limit of the engine.
  for (let start = 0; start < view.length; start += 0x8000) {
    binary += String.fromCharCode(...view.subarray(start, start + 0x8000));
  }

  return btoa(binary);
}

/** Shows the bot's browser live. A tap on the picture clicks the same point of the page. */
export function Browser({ server: { origin }, bot }: { server: Server; bot: BotSummary }) {
  const [frame, setFrame] = useState<string | null>(null);
  const [frameRatio, setFrameRatio] = useState(NORMAL_SCREEN_RATIO);
  const [pageWidth, setPageWidth] = useState(1280);
  const [address, setAddress] = useState("");
  const [size, setSize] = useState({ width: 0, height: 0 });
  const socket = useRef<WebSocket | null>(null);

  useEffect(() => {
    let closed = false;
    let retry: ReturnType<typeof setTimeout> | undefined;

    const connect = () => {
      const opened = new WebSocket(
        `${origin.replace(/^http/, "ws")}${BROWSER_STREAM_PATH}/${bot.id}`,
      );
      opened.binaryType = "arraybuffer";
      socket.current = opened;

      // A frame arrives as two messages: its details as text, then its picture as bytes.
      let details: { seq?: number; metadata: { deviceWidth: number } } | undefined;

      opened.addEventListener("open", () =>
        opened.send(JSON.stringify({ type: "config", maxFps: FRAMES_PER_SECOND })),
      );

      opened.addEventListener("message", (event) => {
        if (event.data instanceof ArrayBuffer) {
          // Each picture belongs to the details right before it. A picture without details is dropped.
          const pictureDetails = details;
          details = undefined;
          if (pictureDetails === undefined) {
            return;
          }

          setFrame(`data:image/jpeg;base64,${toBase64(event.data)}`);
          setPageWidth(pictureDetails.metadata.deviceWidth);

          // The ack tells the browser that this client is ready for the next frame.
          if (pictureDetails.seq !== undefined) {
            opened.send(JSON.stringify({ type: "ack", seq: pictureDetails.seq }));
          }

          return;
        }

        const message = JSON.parse(String(event.data));

        if (message.type === "tabs") {
          const tabs: ReadonlyArray<{ active: boolean; url: string }> = message.tabs;
          setAddress(tabs.find((tab) => tab.active)?.url ?? "");
        }

        if (message.type === "url") {
          setAddress(message.url);
        }

        if (message.type === "frame") {
          details = message;
        }
      });

      opened.addEventListener("close", () => {
        setFrame(null);
        setAddress("");
        if (!closed) {
          retry = setTimeout(connect, RECONNECT_DELAY_MS);
        }
      });
    };
    connect();

    return () => {
      closed = true;
      clearTimeout(retry);
      socket.current?.close();
    };
  }, [origin, bot.id]);

  /** Clicks the point of the page that the operator tapped on the picture. */
  const click = ({ nativeEvent }: GestureResponderEvent) => {
    const opened = socket.current;
    if (opened?.readyState !== WebSocket.OPEN || size.width === 0) {
      return;
    }

    const point = {
      x: Math.round((nativeEvent.locationX / size.width) * pageWidth),
      y: Math.round((nativeEvent.locationY / size.height) * (pageWidth / frameRatio)),
      button: "left",
      clickCount: 1,
    };
    opened.send(JSON.stringify({ type: "input_mouse", eventType: "mousePressed", ...point }));
    opened.send(JSON.stringify({ type: "input_mouse", eventType: "mouseReleased", ...point }));
  };

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      className="bg-background"
      contentContainerClassName="gap-3 p-4"
    >
      {frame === null ? (
        <Text className="text-sm text-muted-foreground">
          {bot.name} has no open browser. The page shows here when the bot opens one.
        </Text>
      ) : (
        <>
          <Text selectable numberOfLines={1} className="text-sm text-muted-foreground">
            {address}
          </Text>
          <Pressable
            accessibilityLabel={`The browser of ${bot.name}`}
            onPress={click}
            onLayout={({ nativeEvent }) => setSize(nativeEvent.layout)}
          >
            <View className="overflow-hidden rounded-xl border border-border">
              <Image
                source={frame}
                contentFit="contain"
                onLoad={({ source }) => setFrameRatio(source.width / source.height)}
                style={{ width: "100%", aspectRatio: frameRatio }}
              />
            </View>
          </Pressable>
        </>
      )}
    </ScrollView>
  );
}
