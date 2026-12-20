import { BROWSER_STREAM_PATH, type BotId, type BotSummary } from "@clots/contracts";
import { Image } from "expo-image";
import { Keyboard } from "lucide-react-native";
import { useIsFocused, useRouter } from "expo-router";
import { useRef, useState, type ComponentRef, type RefObject } from "react";
import * as Haptics from "expo-haptics";
import { Pressable, ScrollView, TextInput, View } from "react-native";

import { Spinner } from "@/components/ui/spinner";
import { Text } from "@/components/ui/text";
import { useCssVariable } from "@/hooks/use-css-variable";
import { useMountEffect } from "@/hooks/use-mount-effect";
import { useStore } from "@/hooks/use-store";
import { appFocused } from "@/utils/app-focus";
import type { Server } from "@/utils/server";
import { translucent } from "@/utils/translucent";

/** The frame rate of the inline details preview card. */
const INLINE_FPS = 3;

/** The frame rate of the full-screen computer view on mobile. */
const FULLSCREEN_FPS = 10;

/** The first wait before the view looks again for a browser that the bot has not started yet. */
const RECONNECT_MIN_DELAY_MS = 3000;

/** The longest wait between reconnect tries when no browser is running. */
const RECONNECT_MAX_DELAY_MS = 30_000;

/** The width of the normal screen, for the time before the first frame tells the page width. */
const NORMAL_PAGE_WIDTH = 1280;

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

/**
 * Holds the live browser WebSocket while its screen is focused and the app is in the foreground.
 * Unmounting when blurred or backgrounded closes the socket and cancels reconnect timers.
 */
function BrowserStream({
  origin,
  client,
  botId,
  maxFps,
  sharp,
  socket,
  onFrame,
  onClose,
}: {
  origin: string;
  client: Server["client"];
  botId: BotId;
  maxFps: number;
  /** Asks for sharp pictures, which the operator needs to read a page while they take it over. */
  sharp: boolean;
  /** Holds the open socket, so the screen can send the operator's taps and keys on it. */
  socket: RefObject<WebSocket | null>;
  onFrame: (frame: string, pageWidth: number) => void;
  onClose: () => void;
}) {
  useMountEffect(() => {
    let closed = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let retryDelay = RECONNECT_MIN_DELAY_MS;

    const connect = () => {
      // A bot of an added server streams from there.
      const botOrigin = client.originOf(botId) || origin;
      const query = new URLSearchParams({ maxFps: String(maxFps), sharp: sharp ? "1" : "0" });
      const opened = new WebSocket(
        `${botOrigin.replace(/^http/, "ws")}${BROWSER_STREAM_PATH}/${botId}?${query}`,
      );
      opened.binaryType = "arraybuffer";
      socket.current = opened;

      // A frame arrives as two messages: its details as text, then its picture as bytes.
      let details: { seq?: number; metadata?: { deviceWidth?: number } } | undefined;

      opened.addEventListener("open", () =>
        opened.send(JSON.stringify({ type: "config", maxFps, sharp })),
      );

      opened.addEventListener("message", (event) => {
        // Reset backoff only after a live browser answers, since the proxy upgrades even without one.
        retryDelay = RECONNECT_MIN_DELAY_MS;

        if (event.data instanceof ArrayBuffer) {
          // Each picture belongs to the details right before it. A picture without details is dropped.
          const pictureDetails = details;
          details = undefined;
          if (pictureDetails === undefined) {
            return;
          }

          onFrame(
            `data:image/jpeg;base64,${toBase64(event.data)}`,
            pictureDetails.metadata?.deviceWidth ?? NORMAL_PAGE_WIDTH,
          );

          // The ack tells the browser that this client is ready for the next frame.
          if (pictureDetails.seq !== undefined) {
            opened.send(JSON.stringify({ type: "ack", seq: pictureDetails.seq }));
          }

          return;
        }

        const message = JSON.parse(String(event.data));

        if (message.type === "frame") {
          details = message;
        }
      });

      opened.addEventListener("close", () => {
        if (socket.current !== opened) {
          return;
        }

        socket.current = null;
        if (closed) {
          return;
        }

        onClose();
        const delay = retryDelay;
        retryDelay = Math.min(retryDelay * 2, RECONNECT_MAX_DELAY_MS);
        retry = setTimeout(connect, delay);
      });
    };

    connect();

    return () => {
      closed = true;
      clearTimeout(retry);
      socket.current?.close();
    };
  });

  return null;
}

/** The delete key, which removes the character before the caret on the page. */
const BACKSPACE = { key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 };

/** Sends one key press and its release to the page, as the web client does for typed text. */
function keyPress(
  send: (message: object) => void,
  key: { key: string; code?: string; windowsVirtualKeyCode?: number; text?: string },
) {
  send({ type: "input_keyboard", eventType: "keyDown", modifiers: 0, ...key });
  send({ type: "input_keyboard", eventType: "keyUp", modifiers: 0, key: key.key });
}

/**
 * Shows the bot's computer: the screen of its browser, live. An `inline` card is a part of the
 * details of the bot: it only watches, it shows only while the screen is live, and a press on the
 * screen opens the screen of its own. There the operator takes over: a tap clicks the page, and
 * the keyboard button types into it, for example to log in.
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
  const screenFocused = useIsFocused();
  const foreground = useStore(appFocused);
  const active = screenFocused && foreground;
  // The last frame stays after the screen stops, so the operator sees where the bot was.
  const [frame, setFrame] = useState<string | null>(null);
  const [live, setLive] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [frameRatio, setFrameRatio] = useState(NORMAL_SCREEN_RATIO);
  const [pageWidth, setPageWidth] = useState(NORMAL_PAGE_WIDTH);
  const [screenWidth, setScreenWidth] = useState(0);
  const muted = useCssVariable("--muted");
  const foregroundColor = useCssVariable("--foreground");
  const socket = useRef<WebSocket | null>(null);
  const keys = useRef<ComponentRef<typeof TextInput>>(null);
  // The text in the hidden field. Each change goes to the page as the keys that make the difference.
  const typedText = useRef("");

  // The page opens at the normal screen size, also when the bot made it tall or narrow, as on the web.
  useMountEffect(() => {
    if (!inline) {
      client.navigateBrowser(bot.id, "resetViewport").catch(() => undefined);
    }
  });

  const send = (message: object) => {
    if (socket.current?.readyState === WebSocket.OPEN) {
      socket.current.send(JSON.stringify(message));
    }
  };

  /** Clicks the page where the operator tapped its picture. */
  const click = (atX: number, atY: number) => {
    const scale = pageWidth / screenWidth;
    const point = { x: Math.round(atX * scale), y: Math.round(atY * scale) };

    for (const eventType of ["mousePressed", "mouseReleased"]) {
      send({ type: "input_mouse", eventType, ...point, button: "left", clickCount: 1 });
    }
  };

  /** Types what the operator typed on the phone's keyboard into the page, one key at a time. */
  const typeText = (typed: string) => {
    for (const character of typed) {
      // A line break is an Enter press. Every other character arrives as typed text.
      keyPress(
        send,
        character === "\n"
          ? { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" }
          : { key: character, text: character },
      );
    }
  };

  let status = "Live";
  if (frame === null) {
    status = "Connecting";
  } else if (!live) {
    status = "Stopped";
  } else if (!inline) {
    status = "Live. Tap the page to click it.";
  }

  const stop = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setStopping(true);
    // A failed stop gives the button back.
    client.stopBrowser(bot.id).catch(() => setStopping(false));
  };

  return (
    <>
      {active && (
        <BrowserStream
          key={`${origin}:${bot.id}:${inline ? "inline" : "full"}`}
          origin={origin}
          client={client}
          botId={bot.id}
          maxFps={inline ? INLINE_FPS : FULLSCREEN_FPS}
          sharp={!inline}
          socket={socket}
          onFrame={(received, width) => {
            setFrame(received);
            setPageWidth(width);
            setLive(true);
          }}
          onClose={() => {
            setLive(false);
            setStopping(false);
          }}
        />
      )}

      {(!inline || live) && (
        <View className="rounded-[18px] p-1.5" style={{ backgroundColor: translucent(muted, 0.6) }}>
          <View className="flex-row items-center justify-between px-1 py-1">
            <View className="shrink">
              <Text numberOfLines={1} className="text-base text-foreground">
                {bot.name}'s screen
              </Text>
              <Text className="text-sm text-muted-foreground">{status}</Text>
            </View>
            {!inline && live && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Type on the page"
                onPress={() => keys.current?.focus()}
                hitSlop={2}
                className="ml-auto size-10 items-center justify-center rounded-full bg-secondary active:bg-accent"
              >
                <Keyboard size={18} color={foregroundColor} />
              </Pressable>
            )}
            {/* A stopped screen has nothing to stop. */}
            {(live || frame === null) && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={stopping ? "Stopping" : "Stop"}
                disabled={stopping}
                onPress={stop}
                // The touch area is 44, the least that a finger hits well.
                hitSlop={2}
                className="size-10 items-center justify-center rounded-full bg-secondary active:bg-accent"
              >
                {/* The square is the stop mark of the send button of the thread. */}
                {stopping ? (
                  <Spinner size={16} />
                ) : (
                  <View className="size-3.5 rounded-[3px] bg-foreground" />
                )}
              </Pressable>
            )}
          </View>

          <Pressable
            accessibilityRole={inline ? "button" : "none"}
            accessibilityLabel={inline ? "Open the computer" : undefined}
            disabled={!inline && !live}
            onPress={(event) => {
              if (!inline) {
                click(event.nativeEvent.locationX, event.nativeEvent.locationY);

                return;
              }

              router.push({ pathname: "/bots/[botId]/browser", params: { botId: bot.id } });
            }}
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
                onLayout={(event) => setScreenWidth(event.nativeEvent.layout.width)}
                // The tap lands on the press area around the picture, so its point is on the picture.
                pointerEvents="none"
                style={{ width: "100%", aspectRatio: frameRatio, opacity: live ? 1 : 0.5 }}
              />
            )}
          </Pressable>

          {/* The field is out of sight: it only brings up the keyboard and hands each key to the page. */}
          {!inline && (
            <TextInput
              ref={keys}
              onChangeText={(next) => {
                const previous = typedText.current;
                typedText.current = next;
                let kept = 0;
                while (kept < previous.length && previous[kept] === next[kept]) {
                  kept += 1;
                }

                // An autocorrect or a delete can change text before the end, so the page deletes back to it first.
                for (let index = kept; index < previous.length; index += 1) {
                  keyPress(send, BACKSPACE);
                }

                typeText(next.slice(kept));
              }}
              onKeyPress={({ nativeEvent }) => {
                // An empty field reports no change for a delete, but the page can still have text to delete.
                if (nativeEvent.key === "Backspace" && typedText.current === "") {
                  keyPress(send, BACKSPACE);
                }
              }}
              onSubmitEditing={() => typeText("\n")}
              submitBehavior="submit"
              autoCapitalize="none"
              autoCorrect={false}
              spellCheck={false}
              accessibilityLabel="Keys for the page"
              className="absolute size-px opacity-0"
            />
          )}
        </View>
      )}
    </>
  );
}

/** Shows the computer of a bot as a screen of its own. */
export function Browser({ server, bot }: { server: Server; bot: BotSummary }) {
  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      className="bg-background"
      contentContainerClassName="px-4 pt-2 pb-6"
    >
      <ComputerCard key={`${server.origin}:${bot.id}`} server={server} bot={bot} />
    </ScrollView>
  );
}
