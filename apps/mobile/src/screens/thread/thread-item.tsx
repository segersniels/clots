import {
  formatClock,
  pullRequestsIn,
  SENDER_LABELS,
  showsTimeLabel,
  workedForTitle,
  type KnownNames,
  type Servers,
} from "@clots/client-runtime";
import type { BotSummary, Message as ThreadMessage } from "@clots/contracts";
import { useState } from "react";
import { View } from "react-native";
import Animated, {
  Easing,
  FadeIn,
  Keyframe,
  useReducedMotion,
  withSpring,
  withTiming,
  type EntryExitAnimationFunction,
} from "react-native-reanimated";

import { Markdown } from "@/components/markdown";
import { Bubble, Message } from "@/components/ui/bubble";

import { MessageAttachments } from "./message-attachments";
import { PullRequestRow } from "./pull-request-row";
import { Steps } from "./steps";
import { Text } from "@/components/ui/text";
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

/** Shows a new message with less motion: it only fades in. */
const MESSAGE_FADE_IN = FadeIn.duration(150);

/** Holds the messages that already came in, so a row that the list mounts again stays still. */
const cameIn = new Set<string>();

const isFromBot = (message: ThreadMessage) =>
  message.role === "assistant" || message.role === "trace";

/** Draws one message of the thread: a reply, a message on the operator's side, a trace or a divider. */
export function ThreadItem({
  message,
  previous,
  sending,
  arrives,
  origin,
  client,
  references,
}: {
  message: ThreadMessage;
  /** The message above it, which decides the time label, the spacing and a trace's duration. */
  previous: ThreadMessage | undefined;
  /** The server has not stored the message yet. */
  sending: boolean;
  /** The message came while the thread was open, so it comes in with motion. */
  arrives: boolean;
  /** The origin of the server, which serves the files of a message. */
  origin: string;
  /** The servers, which load the pull requests that a reply links to. */
  client: Servers;
  /** The known skills and bots, which show as chips in a message on the operator's side. */
  references: { known: KnownNames; bots: ReadonlyArray<BotSummary> };
}) {
  const [comesIn] = useState(() => arrives && !cameIn.has(message.id));
  const lessMotion = useReducedMotion();
  const showsTime = showsTimeLabel(message, previous);
  const fromBot = isFromBot(message);

  useMountEffect(() => {
    if (comesIn) {
      cameIn.add(message.id);
    }
  });
  // Messages from the same side sit close together. A change of side gets more room.
  const changesSide = previous !== undefined && isFromBot(previous) !== fromBot;

  // A compaction or a settings change is no message but a divider: the bot works differently after it.
  if (message.role === "compact" || message.role === "settings") {
    return (
      <View className="flex-row items-center gap-3 py-3">
        <View className="h-px flex-1 bg-border" />
        <Text className="text-[11px] text-muted-foreground">{message.text}</Text>
        <View className="h-px flex-1 bg-border" />
      </View>
    );
  }

  if (message.role === "trace") {
    return (
      <View className="px-1 pt-2">
        <Steps steps={message.steps} title={workedForTitle(message, previous)} running={false} />
        {/* What the bot looked at, such as a design, shows without opening the steps. */}
        <MessageAttachments message={message} origin={origin} />
      </View>
    );
  }

  const senderLabel = SENDER_LABELS[message.role];
  const comingIn = fromBot ? REPLY_IN : SENT_IN;

  return (
    <Animated.View
      // A trace takes the place of the live steps, so only a bubble comes in with motion.
      {...(comesIn && { entering: lessMotion ? MESSAGE_FADE_IN : comingIn })}
      // The bubble grows from its own corner, on the side of its sender.
      style={{ transformOrigin: fromBot ? "left bottom" : "right bottom" }}
      className={changesSide && !showsTime ? "pt-3" : ""}
    >
      {showsTime && (
        <Text className="py-3 text-center text-[11px] text-muted-foreground">
          {formatClock(message.createdAt)}
        </Text>
      )}
      {fromBot ? (
        <View className="gap-1.5">
          <Message>
            <Bubble variant="muted">
              <Markdown files={{ origin, botId: message.botId }} references={references}>
                {message.text}
              </Markdown>
            </Bubble>
          </Message>
          {/* A pull request that the reply links to shows under it, so the operator can review it here. */}
          {pullRequestsIn(message.text).map((pullRequestRef) => (
            <PullRequestRow
              key={`${pullRequestRef.owner}/${pullRequestRef.repo}#${pullRequestRef.number}`}
              client={client}
              botId={message.botId}
              pullRequestRef={pullRequestRef}
            />
          ))}
        </View>
      ) : (
        <Message align="end" sending={sending}>
          {senderLabel !== undefined && (
            <Text className="text-xs text-muted-foreground">{senderLabel}</Text>
          )}
          {/* The server has no files to open while the message is on its way. */}
          {!sending && <MessageAttachments message={message} origin={origin} />}
          {/* A message can be files only. */}
          {message.text !== "" && (
            <Bubble variant={senderLabel === undefined ? "default" : "outline"}>
              {/* A message from another bot shows the images of its host, as a reply does. */}
              <Markdown
                inverted={senderLabel === undefined}
                references={references}
                typed
                {...(message.role === "bot" && { files: { origin, botId: message.botId } })}
              >
                {message.text}
              </Markdown>
            </Bubble>
          )}
        </Message>
      )}
    </Animated.View>
  );
}
