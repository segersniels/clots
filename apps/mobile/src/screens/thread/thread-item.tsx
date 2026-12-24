import {
  botMessageParts,
  formatClock,
  messageSender,
  pullRequestsIn,
  replyQuote,
  SENDER_LABELS,
  showsTimeLabel,
  type KnownNames,
  type Receipt,
  type Servers,
} from "@clots/client-runtime";
import type { BotSummary, Message as ThreadMessage, ThreadLiveState } from "@clots/contracts";
import { Image } from "expo-image";
import { CornerDownRight } from "lucide-react-native";
import {
  useState,
  type ComponentProps,
  type ComponentRef,
  type ReactNode,
  type RefObject,
} from "react";
import { View } from "react-native";
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  Keyframe,
  LayoutAnimationConfig,
  LinearTransition,
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
  type EntryExitAnimationFunction,
} from "react-native-reanimated";

import { Markdown } from "@/components/markdown";
import { Bubble, Message } from "@/components/ui/bubble";

import { Activity } from "./activity";
import { MessageAttachments } from "./message-attachments";
import { MessageMenu } from "./message-menu";
import { PullRequestRow } from "./pull-request-row";
import { Text } from "@/components/ui/text";
import { useCharacterPictures } from "@/hooks/use-character-pictures";
import { useCssVariable } from "@/hooks/use-css-variable";
import { useMountEffect } from "@/hooks/use-mount-effect";

/** Settles a sent message without overshoot: sending carries no momentum, so it does not bounce. */
const SENT_SPRING = { duration: 300, dampingRatio: 1 };

/** Expands a message that the operator sends out of the message field, from its corner. */
const SENT_IN: EntryExitAnimationFunction = () => {
  "worklet";

  return {
    initialValues: { opacity: 0, transform: [{ translateY: 12 }, { scale: 0.85 }] },
    animations: {
      opacity: withTiming(1, { duration: 150 }),
      transform: [
        { translateY: withSpring(0, SENT_SPRING) },
        { scale: withSpring(1, SENT_SPRING) },
      ],
    },
  };
};

/** Lifts a reply into its place, with less growth than a sent message so the two do not compete. */
const REPLY_IN = new Keyframe({
  0: { opacity: 0, transform: [{ translateY: 12 }, { scale: 0.96 }] },
  100: {
    opacity: 1,
    transform: [{ translateY: 0 }, { scale: 1 }],
    easing: Easing.bezier(0.23, 1, 0.32, 1),
  },
}).duration(250);

/** Shows a new message with less motion: it only fades in. A fade is not the motion that the setting turns off. */
const MESSAGE_FADE_IN = FadeIn.duration(150).reduceMotion(ReduceMotion.Never);

/** Holds the rows that already came in, so a row that the list mounts again stays still. */
const cameIn = new Set<string>();

/** Grows the bubble of the activity into the size of the reply, smoothly at both ends, so it does not pop. */
export const BUBBLE_GROWS = LinearTransition.duration(300).easing(Easing.bezier(0.77, 0, 0.175, 1));

/** Closes the space of an activity that left with no message, while it fades out. */
export const ACTIVITY_SPACE_CLOSES = LinearTransition.duration(200).easing(
  Easing.bezier(0.77, 0, 0.175, 1),
);

/**
 * Takes the emoji and the dots away before the reply shows. The swap is a fade, which also stays with
 * less motion, so it keeps the same order there: first out, then in.
 */
const ACTIVITY_OUT = FadeOut.duration(100).reduceMotion(ReduceMotion.Never);

/** The time from the swap until the reply starts to show: the activity is gone 50 ms before it. */
const REPLY_TEXT_DELAY_MS = 150;

/** The time the reply takes to fade in after its delay. */
const REPLY_TEXT_FADE_MS = 150;

/** Takes away the activity of a turn that ended with no message, while the thread closes its space. */
const ACTIVITY_LEAVES = FadeOut.duration(150).reduceMotion(ReduceMotion.Never);

/**
 * One row of the thread: a message, or the activity of the bot while it works. A reply takes the key
 * of the activity that it replaces, so it grows out of the same bubble.
 */
export type ThreadRow =
  | { key: string; message: ThreadMessage; activity?: undefined }
  | { key: string; activity: ThreadLiveState; message?: undefined };

/**
 * Builds the rows of the thread, oldest first, with the activity of the bot at the end while it
 * works. A reply and the activity before it both take their key from the message that they follow,
 * so the list keeps the same row when the reply replaces the activity.
 */
export function threadRows(
  messages: ReadonlyArray<ThreadMessage>,
  live: ThreadLiveState,
  /** The message is old enough for a new activity to come under it. */
  isSettled: (message: ThreadMessage) => boolean,
) {
  const rows: ThreadRow[] = [];
  let follows = "start";

  for (const message of messages) {
    // A trace shows only its files, so one without files takes no row and no gap.
    if (message.role === "trace" && message.attachments.length === 0) {
      continue;
    }

    rows.push({ key: message.role === "assistant" ? `after:${follows}` : message.id, message });

    // The files of a trace come before the reply of the same turn, so they do not move its key.
    if (message.role !== "trace") {
      follows = message.id;
    }
  }

  const newest = rows.at(-1)?.message;
  const waits = newest !== undefined && !isSettled(newest);

  if (!waits && (live.status === "working" || live.steps.length > 0)) {
    rows.push({ key: `after:${follows}`, activity: live });
  }

  return rows;
}

type AnimatedStyle = ComponentProps<typeof Animated.View>["style"];

const isFromBot = (message: ThreadMessage) =>
  message.role === "assistant" || message.role === "trace";

/** Draws one row of the thread: the activity, a reply, a message on the operator's side, the files of a trace or a divider. */
export function ThreadItem({
  row,
  previous,
  sending,
  receipt,
  arrives,
  origin,
  client,
  references,
  selecting,
  onSelectText,
  onReply,
  rowStyle,
  alone,
}: {
  row: ThreadRow;
  /** The message above it, which decides the time label and the spacing. */
  previous: ThreadMessage | undefined;
  /** The server has not stored the message yet. */
  sending: boolean;
  /** What became of the message. Only the newest message of the operator shows it. */
  receipt?: Receipt | undefined;
  /** The message came while the thread was open, so it comes in with motion. */
  arrives: boolean;
  /** The origin of the server, which serves the files of a message. */
  origin: string;
  /** The servers, which load the pull requests that a reply links to. */
  client: Servers;
  /** The known skills and bots, which show as chips in a message on the operator's side. */
  references: { known: KnownNames; bots: ReadonlyArray<BotSummary> };
  /** The operator selects text in this message. */
  selecting: boolean;
  onSelectText: () => void;
  /** Starts a reply to the message. The bot can be on a server that knows no replies. */
  onReply: ((bubble: RefObject<ComponentRef<typeof View> | null>) => void) | undefined;
  /** Hides the row while its message stands on the reply screen. */
  rowStyle?: AnimatedStyle;
  /**
   * The message stands by itself on the reply screen: it has no menu, no pull requests and no line of
   * its own reply. The styles fade its time in, and make a bot bubble stand out from the blur.
   */
  alone?: { timeStyle: AnimatedStyle; bubbleStyle: AnimatedStyle };
}) {
  const { message } = row;
  const [comesIn] = useState(() => arrives && !cameIn.has(row.key));
  // Only a row that started as the activity grows into its message.
  const [grows] = useState(() => row.activity !== undefined);
  const lessMotion = useReducedMotion();
  const mutedForeground = useCssVariable("--muted-foreground");
  const showsTime = message !== undefined && showsTimeLabel(message, previous);
  const fromBot = message === undefined || isFromBot(message);

  useMountEffect(() => {
    if (comesIn) {
      cameIn.add(row.key);
    }
  });
  const repliedTo = alone !== undefined ? undefined : message?.replyTo;
  // Messages from the same sender sit close together. A change of sender gets more room, and so does a reply.
  const changesSender =
    previous !== undefined &&
    (repliedTo !== undefined ||
      messageSender(previous) !== (message === undefined ? "this bot" : messageSender(message)));

  // A compaction or a settings change is no message but a divider: the bot works differently after it.
  if (message?.role === "compact" || message?.role === "settings") {
    return (
      <View className="flex-row items-center gap-3 py-3">
        <View className="h-px flex-1 bg-border" />
        <Text className="text-[11px] text-muted-foreground">{message.text}</Text>
        <View className="h-px flex-1 bg-border" />
      </View>
    );
  }

  // A trace shows only what the bot looked at, such as a design. The thread leaves out a trace without files.
  if (message?.role === "trace") {
    return (
      <View className="px-1">
        <MessageAttachments message={message} origin={origin} />
      </View>
    );
  }

  const comingIn = fromBot ? REPLY_IN : SENT_IN;
  const operatorMessage = fromBot ? undefined : message;
  const fromOtherBot =
    operatorMessage?.role === "bot" ? botMessageParts(operatorMessage.text) : null;
  const senderLabel =
    operatorMessage && fromOtherBot === null ? SENDER_LABELS[operatorMessage.role] : undefined;
  // A bot on a linked server has no character here, because this server does not know its look.
  const otherBot =
    fromOtherBot?.server === undefined
      ? references.bots.find((bot) => bot.name === fromOtherBot?.name)
      : undefined;

  return (
    <Animated.View
      {...(comesIn && { entering: lessMotion ? MESSAGE_FADE_IN : comingIn })}
      // The activity of a turn that ends with no message leaves nothing behind.
      {...(message === undefined && { exiting: ACTIVITY_LEAVES })}
      // The bubble grows from its own corner, on the side of its sender.
      style={[{ transformOrigin: fromBot ? "left bottom" : "right bottom" }, rowStyle]}
      className={changesSender && !showsTime ? "pt-3" : ""}
    >
      {showsTime && (
        <Animated.View style={alone?.timeStyle}>
          <Text className="py-3 text-center text-[11px] text-muted-foreground">
            {formatClock(message.createdAt)}
          </Text>
        </Animated.View>
      )}
      {operatorMessage === undefined ? (
        <View className="gap-1.5">
          <Message>
            <MessageMenu
              side="left"
              text={alone !== undefined ? undefined : message?.text}
              selecting={selecting}
              onSelectText={onSelectText}
              onReply={onReply}
            >
              <Bubble
                variant="muted"
                style={alone?.bubbleStyle}
                {...(grows && !lessMotion && { layout: BUBBLE_GROWS })}
              >
                {message === undefined ? (
                  <Animated.View exiting={ACTIVITY_OUT}>
                    <Activity live={row.activity} />
                  </Animated.View>
                ) : (
                  <ReplyText grows={grows}>
                    <Markdown
                      files={{ origin, botId: message.botId }}
                      references={references}
                      selecting={selecting}
                    >
                      {message.text}
                    </Markdown>
                  </ReplyText>
                )}
              </Bubble>
            </MessageMenu>
          </Message>
          {/* A pull request that the reply links to shows under it, so the operator can review it here. */}
          {message !== undefined &&
            alone === undefined &&
            pullRequestsIn(message.text).map((pullRequestRef) => (
              <PullRequestRow
                key={`${pullRequestRef.owner}/${pullRequestRef.repo}#${pullRequestRef.number}`}
                client={client}
                botId={message.botId}
                pullRequestRef={pullRequestRef}
              />
            ))}
        </View>
      ) : (
        <Message align="end">
          {senderLabel !== undefined && (
            <Text className="text-xs text-muted-foreground">{senderLabel}</Text>
          )}
          {/* The header names the sender once for each run of messages, as in a group chat. */}
          {fromOtherBot !== null && (previous === undefined || changesSender || showsTime) && (
            // The header lines up with the text in the bubble, not with its edge.
            <View className="flex-row items-center gap-1 px-4">
              {otherBot !== undefined && <SenderPicture bot={otherBot} />}
              <Text
                numberOfLines={1}
                className="shrink text-xs leading-4 font-medium text-muted-foreground"
              >
                {fromOtherBot.name}
                {fromOtherBot.server !== undefined && (
                  <Text className="text-xs leading-4 font-normal text-muted-foreground">
                    {` on ${fromOtherBot.server}`}
                  </Text>
                )}
              </Text>
            </View>
          )}
          {repliedTo !== undefined && (
            // The line ends at the text in the bubble, not at its edge.
            <View className="flex-row items-center gap-1.5 px-4">
              <CornerDownRight size={14} color={mutedForeground} />
              <Text
                numberOfLines={1}
                className="shrink text-xs leading-4 font-medium text-muted-foreground"
              >
                {replyQuote(repliedTo)}
              </Text>
            </View>
          )}
          {/* The server has no files to open while the message is on its way. */}
          {!sending && <MessageAttachments message={operatorMessage} origin={origin} />}
          {/* A message can be files only. */}
          {operatorMessage.text !== "" && (
            <MessageMenu
              side="right"
              text={alone !== undefined ? undefined : (fromOtherBot?.text ?? operatorMessage.text)}
              selecting={selecting}
              onSelectText={onSelectText}
              onReply={onReply}
            >
              <Bubble variant={operatorMessage.role === "user" ? "default" : "outline"}>
                {/* A message from another bot shows the images of its host, as a reply does. */}
                <Markdown
                  inverted={operatorMessage.role === "user"}
                  references={references}
                  typed
                  selecting={selecting}
                  {...(operatorMessage.role === "bot" && {
                    files: { origin, botId: operatorMessage.botId },
                  })}
                >
                  {fromOtherBot?.text ?? operatorMessage.text}
                </Markdown>
              </Bubble>
            </MessageMenu>
          )}
          {receipt !== undefined && <ReceiptLabel receipt={receipt} />}
        </Message>
      )}
    </Animated.View>
  );
}

/** The text for each state of a message. A message on its way shows none. */
const RECEIPT_LABELS = { sending: undefined, delivered: "Delivered", seen: "Seen" } as const;

/** Swaps one state for the next. A fade is not the motion that the setting for less motion turns off. */
const RECEIPT_IN = FadeIn.duration(200).reduceMotion(ReduceMotion.Never);
const RECEIPT_OUT = FadeOut.duration(150).reduceMotion(ReduceMotion.Never);

/** Tells under a message whether the bot has it. The line has its height from the start, so a new state never moves the thread. */
function ReceiptLabel({ receipt }: { receipt: Receipt }) {
  const label = RECEIPT_LABELS[receipt];

  return (
    // The line ends at the text in the bubble, not at its edge.
    <View className="h-4 w-24 px-4">
      {/* A label that was there when the thread opened does not fade in. */}
      <LayoutAnimationConfig skipEntering>
        {label !== undefined && (
          <Animated.View
            key={label}
            entering={RECEIPT_IN}
            exiting={RECEIPT_OUT}
            className="absolute right-4"
          >
            <Text className="text-xs leading-4 text-muted-foreground">{label}</Text>
          </Animated.View>
        )}
      </LayoutAnimationConfig>
    </View>
  );
}

/**
 * Shows the bot that sent a message as a still picture. A character this small only tells who the
 * sender is, so it takes no canvas and no motion. Its place stays free until the drawing is ready.
 */
function SenderPicture({ bot }: { bot: BotSummary }) {
  const picture = useCharacterPictures([bot]).get(bot.name);

  // Each start of the app draws the picture again, so a disk cache could only show an old look.
  return <Image source={picture ?? null} cachePolicy="memory" style={{ width: 16, height: 16 }} />;
}

/**
 * Shows the text of a reply. In a bubble that grows out of the activity, the text has its final width
 * at once and the bubble clips it, so it does not wrap again. It stays hidden from its first frame
 * until the activity is gone, so the two never show together.
 */
function ReplyText({ grows, children }: { grows: boolean; children: ReactNode }) {
  const opacity = useSharedValue(grows ? 0 : 1);
  const style = useAnimatedStyle(() => ({ opacity: opacity.get() }));

  useMountEffect(() => {
    if (!grows) {
      return;
    }

    opacity.set(
      withDelay(
        REPLY_TEXT_DELAY_MS,
        withTiming(1, { duration: REPLY_TEXT_FADE_MS, reduceMotion: ReduceMotion.Never }),
        ReduceMotion.Never,
      ),
    );
  });

  return <Animated.View style={style}>{children}</Animated.View>;
}

/** A turn usually ends right after its last reply, so a new activity waits this long under a reply. */
const REPLY_SETTLE_MS = 300;

/** A sent message comes to rest first, so it and the activity of its answer do not compete. */
const SENT_SETTLE_MS = 700;

/**
 * Tells whether a new activity waits under a new message of this role. The files of a trace and a
 * divider come in the middle of a turn, so the activity stays under them.
 */
export const settles = ({ role }: ThreadMessage) =>
  role !== "trace" && role !== "compact" && role !== "settings";

/** Waits until a new message settled, then tells the thread. The thread keys it by the message, so each message waits once. */
export function MessageSettle({
  message,
  onSettled,
}: {
  message: ThreadMessage;
  onSettled: () => void;
}) {
  useMountEffect(() => {
    const timer = setTimeout(onSettled, isFromBot(message) ? REPLY_SETTLE_MS : SENT_SETTLE_MS);

    return () => clearTimeout(timer);
  });

  return null;
}
