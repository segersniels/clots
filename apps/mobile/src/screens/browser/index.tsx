import { BROWSER_STREAM_PATH, type BotSummary } from "@clots/contracts";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import * as Haptics from "expo-haptics";
import { Lock, Square } from "lucide-react-native";
import { Pressable, ScrollView, View } from "react-native";

import { Spinner } from "@/components/ui/spinner";
import { useCssVariable } from "@/hooks/use-css-variable";
import { translucent } from "@/utils/translucent";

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

/** Splits an address into its host and the rest, so the host can stand out. An address that is no URL stays whole. */
function addressParts(address: string) {
  try {
    const url = new URL(address);
    const rest = `${url.pathname}${url.search}${url.hash}`;

    return { secure: url.protocol === "https:", host: url.host, rest: rest === "/" ? "" : rest };
  } catch {
    return { secure: false, host: address, rest: "" };
  }
}

/**
 * Shows the bot's computer: the screen of its browser, live. The phone only watches. An `inline`
 * card is a part of the details of the bot: it shows only while the screen is live, and a press
 * on the screen opens the Computer screen for a bigger view.
 */
export function ComputerCard({
  server: { origin, client },
  bot,
  inline = false,
}: {
  server: Server;
  bot: BotSummary;
  inline?: boolean;
}) {
  const router = useRouter();
  // The last frame stays after the screen stops, so the operator sees where the bot was.
  const [frame, setFrame] = useState<string | null>(null);
  const [live, setLive] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [frameRatio, setFrameRatio] = useState(NORMAL_SCREEN_RATIO);
  const [address, setAddress] = useState("");
  const socket = useRef<WebSocket | null>(null);
  const { secure, host, rest } = addressParts(address);
  const mutedForeground = useCssVariable("--muted-foreground");
  const foreground = useCssVariable("--foreground");
  const muted = useCssVariable("--muted");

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
      let details: { seq?: number } | undefined;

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
          setLive(true);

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
        setLive(false);
        setStopping(false);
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

  const stop = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setStopping(true);
    // A failed stop gives the button back.
    client.stopBrowser(bot.id).catch(() => setStopping(false));
  };

  if (inline && !live) {
    return null;
  }

  return (
    <View className="rounded-[18px] p-1.5" style={{ backgroundColor: translucent(muted, 0.6) }}>
      <View className="flex-row items-center justify-between px-1 py-1">
        <View className="shrink">
          <Text numberOfLines={1} className="text-base text-foreground">
            {bot.name}'s screen
          </Text>
          <Text className="text-sm text-muted-foreground">
            {frame !== null && !live ? "Stopped" : "Live"}
          </Text>
        </View>
        {/* A stopped screen has nothing to stop. */}
        {(live || frame === null) && (
          <Pressable
            accessibilityRole="button"
            disabled={stopping}
            onPress={stop}
            hitSlop={6}
            className={`h-8 flex-row items-center gap-1.5 rounded-full bg-secondary px-3 active:bg-accent ${stopping ? "opacity-50" : ""}`}
          >
            <Square size={14} color={foreground} />
            <Text className="text-sm font-medium text-secondary-foreground">
              {stopping ? "Stopping…" : "Stop"}
            </Text>
          </Pressable>
        )}
      </View>

      {frame !== null && (
        <View className="mt-1.5 h-9 flex-row items-center gap-2 rounded-full bg-popover px-3">
          {/* The lock keeps its room on a page without https, so the address does not move. */}
          <Lock size={14} color={secure ? mutedForeground : "transparent"} />
          <Text numberOfLines={1} className="shrink text-sm text-foreground">
            {host}
            <Text className="text-sm text-muted-foreground">{rest}</Text>
          </Text>
        </View>
      )}

      <Pressable
        accessibilityRole={inline ? "button" : "none"}
        accessibilityLabel={inline ? "Open the computer" : undefined}
        disabled={!inline}
        onPress={() =>
          router.push({ pathname: "/bots/[botId]/browser", params: { botId: bot.id } })
        }
        className="mt-1.5 overflow-hidden rounded-xl border border-border"
      >
        {frame === null ? (
          <View
            className="flex-row items-center justify-center gap-2"
            style={{ aspectRatio: NORMAL_SCREEN_RATIO }}
          >
            <Spinner size={16} />
            <Text className="shrink text-sm text-muted-foreground">
              Connecting to {bot.name}'s screen
            </Text>
          </View>
        ) : (
          <Image
            source={frame}
            accessibilityLabel={`${bot.name}'s screen`}
            contentFit="contain"
            onLoad={({ source }) => setFrameRatio(source.width / source.height)}
            style={{ width: "100%", aspectRatio: frameRatio, opacity: live ? 1 : 0.5 }}
          />
        )}
      </Pressable>
    </View>
  );
}

/** Shows the computer of a bot as a screen of its own. */
export function Browser({ server, bot }: { server: Server; bot: BotSummary }) {
  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      className="bg-background"
      contentContainerClassName="px-3 pt-2 pb-6"
    >
      <ComputerCard server={server} bot={bot} />
    </ScrollView>
  );
}
