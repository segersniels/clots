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
import { View } from "react-native";

import { Markdown } from "@/components/markdown";
import { Bubble, Message } from "@/components/ui/bubble";

import { MessageAttachments } from "./message-attachments";
import { PullRequestRow } from "./pull-request-row";
import { Steps } from "./steps";
import { Text } from "@/components/ui/text";

const isFromBot = (message: ThreadMessage) =>
  message.role === "assistant" || message.role === "trace";

/** Draws one message of the thread: a reply, a message on the operator's side, a trace or a divider. */
export function ThreadItem({
  message,
  previous,
  sending,
  origin,
  client,
  references,
}: {
  message: ThreadMessage;
  /** The message above it, which decides the time label, the spacing and a trace's duration. */
  previous: ThreadMessage | undefined;
  /** The server has not stored the message yet. */
  sending: boolean;
  /** The origin of the server, which serves the files of a message. */
  origin: string;
  /** The servers, which load the pull requests that a reply links to. */
  client: Servers;
  /** The known skills and bots, which show as chips in a message on the operator's side. */
  references: { known: KnownNames; bots: ReadonlyArray<BotSummary> };
}) {
  const showsTime = showsTimeLabel(message, previous);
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
    return (
      <View className="px-1 pt-2">
        <Steps steps={message.steps} title={workedForTitle(message, previous)} running={false} />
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
    </View>
  );
}
