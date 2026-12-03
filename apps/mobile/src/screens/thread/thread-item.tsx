import { formatClock, formatDuration, type KnownNames } from "@clots/client-runtime";
import type { BotSummary, Message as ThreadMessage, MessageRole } from "@clots/contracts";
import { View } from "react-native";

import { Markdown } from "@/components/markdown";
import { Bubble, Message } from "@/components/ui/bubble";

import { MessageAttachments } from "./message-attachments";
import { Steps } from "./steps";
import { Text } from "@/components/ui/text";

/** A new time label shows when this much time passed since the previous message. */
const TIME_LABEL_GAP_MS = 30 * 60 * 1000;

/** The label above a message on the operator's side that the operator did not type. */
const SENDER_LABELS: Partial<Record<MessageRole, string>> = {
  routine: "Routine",
  bot: "Bot message",
};

const isFromBot = (message: ThreadMessage) =>
  message.role === "assistant" || message.role === "trace";

/** Draws one message of the thread: a reply, a message on the operator's side, a trace or a divider. */
export function ThreadItem({
  message,
  previous,
  sending,
  origin,
  references,
}: {
  message: ThreadMessage;
  /** The message above it, which decides the time label, the spacing and a trace's duration. */
  previous: ThreadMessage | undefined;
  /** The server has not stored the message yet. */
  sending: boolean;
  /** The origin of the server, which serves the files of a message. */
  origin: string;
  /** The known skills and bots, which show as chips in a message on the operator's side. */
  references: { known: KnownNames; bots: ReadonlyArray<BotSummary> };
}) {
  const showsTime =
    previous === undefined || message.createdAt - previous.createdAt > TIME_LABEL_GAP_MS;
  const fromBot = isFromBot(message);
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
    const workedFor = message.createdAt - (previous?.createdAt ?? message.createdAt);

    return (
      <View className="px-1 pt-2">
        <Steps
          steps={message.steps}
          title={`Worked for ${formatDuration(workedFor)}`}
          running={false}
        />
        {/* What the bot looked at, such as a design, shows without opening the steps. */}
        <MessageAttachments message={message} origin={origin} />
      </View>
    );
  }

  const senderLabel = SENDER_LABELS[message.role];

  return (
    <View className={changesSide && !showsTime ? "pt-3" : ""}>
      {showsTime && (
        <Text className="py-3 text-center text-[11px] text-muted-foreground">
          {formatClock(message.createdAt)}
        </Text>
      )}
      {fromBot ? (
        <Message>
          <Bubble variant="muted">
            <Markdown files={{ origin, botId: message.botId }} references={references}>
              {message.text}
            </Markdown>
          </Bubble>
        </Message>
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
    </View>
  );
}
