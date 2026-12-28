import { Character } from "@clots/character";
import {
  botMessageParts,
  formatAgo,
  formatClock,
  LOGIN_RISK,
  messageSender,
  newestReceipt,
  pullRequestsIn,
  replyQuote,
  SENDER_LABELS,
  showsTimeLabel,
  unconfirmedMessages,
  type Receipt,
} from "@clots/client-runtime";
import type {
  ApprovalDecision,
  BotId,
  BotSummary,
  LoginRequest,
  Message as ThreadMessage,
  PendingApproval,
  TraceStepKind,
} from "@clots/contracts";
import {
  ArrowRightIcon,
  CheckIcon,
  CircleAlertIcon,
  CornerDownRightIcon,
  MonitorOffIcon,
} from "lucide-react";
import { useEffectEvent, useRef, useState, type ReactNode } from "react";

import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Message, MessageContent, MessageFooter, MessageHeader } from "@/components/ui/message";
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
  useMessageScroller,
  useMessageScrollerScrollable,
} from "@/components/ui/message-scroller";
import { runsOnText, useBotServer } from "@/hooks/use-bot-server";
import { useMountEffect } from "@/hooks/use-mount-effect";

import { client, useStore } from "../client.ts";
import { windowFocused } from "../lib/window-focus.ts";
import {
  retainSentPreviews,
  sentMessages,
  sentMidTurn,
  type SentMessage,
} from "../sent-messages.ts";
import { readCachedThread, saveCachedThread } from "../thread-cache.ts";
import { Composer } from "./Composer.tsx";
import { CredentialCard } from "./CredentialCard.tsx";
import { PullRequestRow } from "./PullRequestRow.tsx";
import { Markdown } from "./Markdown.tsx";
import { EmptyThread } from "./EmptyThread.tsx";
import { MessageAttachments } from "./MessageAttachments.tsx";
import { botsByMention, knownNames, type KnownNames } from "@clots/client-runtime";

/** The text of the thread's bubbles: a tighter line height than the shadcn default. */
export const BUBBLE = "text-sm leading-normal";

/**
 * Keeps the operator's blue bubble readable in both themes. Its chips sit on solid white with the
 * light theme's green and blue, and its links and inline code take the bubble's white text.
 */
const OPERATOR_BUBBLE_TONES =
  "[&_[data-chip]]:bg-white [&_[data-chip]]:[--success:#1a7f37] [&_[data-chip]]:[--attention:#2f7cf6] [&_[data-streamdown=link]:not(:has([data-chip]))]:underline [&_[data-streamdown=link]:not(:has([data-chip]))]:underline-offset-2 [&_:not(pre)>code]:rounded-[5px] [&_:not(pre)>code]:bg-white/20 [&_:not(pre)>code]:px-1 [&_:not(pre)>code]:py-0";

/**
 * Eases a new thread item in, so that the thread does not jump when it arrives. The transition
 * runs once, when the item first renders.
 */
const ENTER =
  "transition-[opacity,translate] duration-200 ease-out starting:translate-y-2 starting:opacity-0 motion-reduce:starting:translate-y-0";

/** The emoji that the activity bubble shows for each kind of running step. A step without a kind shows the wrench. */
const STEP_EMOJI: Readonly<Record<TraceStepKind, string>> = {
  command: "💻",
  read: "📄",
  edit: "✏️",
  search: "🔍",
  web: "🌐",
  browser: "🖥️",
  message: "💬",
  tool: "🔧",
};

/** The emoji that the activity bubble shows while the bot thinks between steps. */
const THINKING_EMOJI = "🧠";

/** The start delays of the three activity dots, so that the light runs from left to right. */
const ACTIVITY_DOT_DELAYS = [
  "[animation-delay:0ms]",
  "[animation-delay:200ms]",
  "[animation-delay:400ms]",
];

/**
 * Closes the space of a leaving activity bubble while it fades, so the thread settles instead of
 * jumping. The negative margin takes back the gap above it. With reduced motion, the space closes
 * at once after the fade.
 */
const ACTIVITY_LEAVE =
  "-mt-1 grid-rows-[0fr] pt-0 opacity-0 [transition:grid-template-rows_200ms_var(--ease-in-out),padding_200ms_var(--ease-in-out),margin_200ms_var(--ease-in-out),opacity_150ms_var(--ease-out)] motion-reduce:[transition:grid-template-rows_0s_150ms,padding_0s_150ms,margin_0s_150ms,opacity_150ms_var(--ease-out)]";

/**
 * How long the activity bubble waits after a reply before it shows again. A turn often ends right
 * after its last reply, and a bubble that comes and goes at once looks like a glitch.
 */
const ACTIVITY_AFTER_REPLY_MS = 300;

/** Hides a trace that has nothing to show. The thread no longer lists the steps, only the files the bot looked at. */
const isEmptyTrace = (message: ThreadMessage) =>
  message.role === "trace" && message.attachments.length === 0;

/** Shows a sent message as a thread message, after the stored ones, until the server's copy takes its place. */
const toThreadMessage = (sent: SentMessage): ThreadMessage => ({
  id: sent.id,
  botId: sent.botId,
  sequence: Number.POSITIVE_INFINITY,
  role: "user",
  text: sent.text,
  attachments: sent.files.map((file, index) => ({
    id: String(index),
    name: file.name,
    mediaType: file.mediaType,
    size: file.size,
  })),
  steps: [],
  createdAt: sent.createdAt,
});

/** Shows something that the bot says or asks, on the bot's side of the thread. */
function FromBot({ children }: { children: ReactNode }) {
  return (
    <Message>
      <MessageContent>
        <Bubble variant="muted">
          <BubbleContent className={BUBBLE}>{children}</BubbleContent>
        </Bubble>
      </MessageContent>
    </Message>
  );
}

/** Shows the emoji of the bot's step. A new emoji fades in after the old one fades out. */
function ActivityEmoji({ emoji }: { emoji: string }) {
  const [shown, setShown] = useState(emoji);

  return (
    <span
      onTransitionEnd={() => setShown(emoji)}
      className={`flex w-[18px] justify-center text-[18px] leading-none transition-opacity duration-75 ease-out ${shown === emoji ? "" : "opacity-0"}`}
    >
      {shown}
    </span>
  );
}

/** Draws what the bot does now: the emoji of its step and three dots that light up one by one. */
function ActivityRow({ emoji }: { emoji: string }) {
  return (
    <span aria-hidden className="flex h-lh items-center gap-2">
      <ActivityEmoji emoji={emoji} />
      <span className="flex gap-1">
        {ACTIVITY_DOT_DELAYS.map((delay) => (
          <span
            key={delay}
            className={`size-2 animate-[activity-dot_1.2s_ease-in-out_infinite_both] rounded-full bg-muted-foreground ${delay}`}
          />
        ))}
      </span>
    </span>
  );
}

/**
 * Shows that the bot works, as one bot bubble with the emoji of its step. It mounts again after each
 * new message, so a bubble under a reply enters as a new one. A turn that ends without a reply
 * fades the bubble out.
 */
function Activity({
  working,
  emoji,
  label,
  afterReply,
  changesSender,
}: {
  working: boolean;
  emoji: string;
  /** The text that a screen reader reads, such as the title of the running step. */
  label: string;
  /** The last message is a reply, which the bubble just grew into. */
  afterReply: boolean;
  changesSender: boolean;
}) {
  const [phase, setPhase] = useState<"waiting" | "shown" | "leaving" | "gone">(() => {
    if (!working) {
      return "gone";
    }

    return afterReply ? "waiting" : "shown";
  });

  if (working && (phase === "gone" || phase === "leaving")) {
    setPhase("shown");
  }

  if (!working && phase === "waiting") {
    setPhase("gone");
  }

  if (!working && phase === "shown") {
    setPhase("leaving");
  }

  useMountEffect(() => {
    const timer = setTimeout(
      () => setPhase((current) => (current === "waiting" ? "shown" : current)),
      ACTIVITY_AFTER_REPLY_MS,
    );

    return () => clearTimeout(timer);
  });

  if (phase === "waiting" || phase === "gone") {
    return null;
  }

  const leaving = phase === "leaving";

  return (
    <MessageScrollerItem
      messageId="activity"
      onTransitionEnd={(event) =>
        event.target === event.currentTarget &&
        event.propertyName === "grid-template-rows" &&
        leaving &&
        setPhase("gone")
      }
      className={`grid ${leaving ? ACTIVITY_LEAVE : `grid-rows-[1fr] ${changesSender ? "pt-3" : ""} ${ENTER}`}`}
    >
      <div className="min-h-0 overflow-hidden">
        <FromBot>
          <ActivityRow emoji={emoji} />
          <span className="sr-only">{label}</span>
        </FromBot>
      </div>
    </MessageScrollerItem>
  );
}

/**
 * Grows a reply out of the activity bubble that it takes the place of. The bubble eases from the
 * activity size to the reply size, while the emoji and the dots fade out and the text fades in. The
 * text keeps its final width from the first frame, so it never wraps again. With reduced motion,
 * the content fades the same way, but the size does not change.
 */
function growFromActivity(content: HTMLDivElement | null) {
  if (content === null) {
    return;
  }

  const bubble = content.parentElement as HTMLElement;
  const activity = content.firstElementChild as HTMLElement;
  const reply = content.lastElementChild as HTMLElement;

  /** Takes the faded activity off the page, because its dots pulse without end. */
  const hideActivity = () => {
    activity.style.display = "none";
  };

  activity.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 100, fill: "forwards" }).onfinish =
    hideActivity;
  reply.animate([{ opacity: 0 }, { opacity: 1 }], {
    duration: 150,
    delay: 150,
    fill: "backwards",
  });

  if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
    return;
  }

  const final = bubble.getBoundingClientRect();
  const text = content.getBoundingClientRect();
  const row = activity.getBoundingClientRect();
  content.style.width = `${text.width}px`;
  bubble.animate(
    [
      {
        width: `${final.width - text.width + row.width}px`,
        height: `${final.height - text.height + row.height}px`,
      },
      { width: `${final.width}px`, height: `${final.height}px` },
    ],
    {
      duration: 300,
      easing: getComputedStyle(bubble).getPropertyValue("--ease-in-out"),
    },
  ).onfinish = () => {
    content.style.width = "";
  };
}

function Approval({ botId, approval }: { botId: BotId; approval: PendingApproval }) {
  const resolve = (decision: ApprovalDecision) =>
    client.resolveApproval(botId, approval.id, decision);

  return (
    <FromBot>
      <p className="font-medium">Allow {approval.toolName}?</p>
      <pre className="mt-3 max-h-48 overflow-auto rounded-lg bg-background p-3 text-xs break-all whitespace-pre-wrap text-muted-foreground">
        {approval.input}
      </pre>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button onClick={() => resolve("allow")}>Allow once</Button>
        {approval.canAllowAlways && (
          <Button variant="outline" onClick={() => resolve("allowAlways")}>
            Always allow
          </Button>
        )}
        <Button variant="outline" onClick={() => resolve("deny")}>
          Skip
        </Button>
      </div>
    </FromBot>
  );
}

/** Asks the operator to copy another bot's login into this bot's browser, and shows how the copy goes. */
function LoginRequestCard({
  botId,
  target,
  request,
}: {
  botId: BotId;
  target: BotSummary;
  request: LoginRequest;
}) {
  const { from } = request;
  const resolve = (decision: "allow" | "skip") =>
    client.resolveLoginRequest(botId, request.id, decision);

  if (request.state === "done") {
    return (
      <FromBot>
        <p className="flex items-center gap-2">
          <CheckIcon className="size-4 text-attention" />
          Copied. {target.name} reloads the page.
        </p>
      </FromBot>
    );
  }

  const copying = request.state === "copying";
  const allowLabel = { asking: "Allow", copying: "Copying…", failed: "Try again" }[request.state];

  return (
    <FromBot>
      <p className="font-medium">
        Use {from.name}'s login on {request.host}?
      </p>
      <div className="mt-3 rounded-[10px] bg-background px-3 py-2.5">
        <p className="flex items-center gap-2 text-[13.5px] font-medium">
          <span className="flex items-center gap-1.5">
            <Character shape={from.shape} color={from.color} size={22} />
            {from.name}
          </span>
          <ArrowRightIcon className="size-[15px] text-muted-foreground" />
          <span className="flex items-center gap-1.5">
            <Character shape={target.shape} color={target.color} size={22} />
            {target.name}
          </span>
        </p>
        <p className="mt-1.5 text-[12.5px] leading-normal text-muted-foreground">
          Copies this site's cookies and saved data. {target.name} never sees them. {from.name}{" "}
          logged in {formatAgo(from.updatedAt)}. {LOGIN_RISK}
        </p>
      </div>
      {request.state === "failed" && (
        <p className="mt-3 flex items-center gap-2 text-[13px] text-destructive">
          <CircleAlertIcon className="size-4 shrink-0" />
          {request.error}
        </p>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        <Button disabled={copying} onClick={() => resolve("allow")}>
          {copying && <Spinner className="motion-reduce:animate-none" />}
          {allowLabel}
        </Button>
        <Button variant="outline" disabled={copying} onClick={() => resolve("skip")}>
          Skip
        </Button>
      </div>
    </FromBot>
  );
}

/**
 * How many of the latest messages a thread shows when it opens, and how many more it adds at the
 * top. A long history would otherwise render at once and block the page for a moment.
 */
const MESSAGES_PER_PAGE = 50;

/** How many messages a search result brings along on each side when its thread opens around it. */
const MESSAGES_AROUND_JUMP = 5;

/** Shows older messages when the operator scrolls to the top of the thread. */
function OlderMessagesLoader({ hasOlder, onLoad }: { hasOlder: boolean; onLoad: () => void }) {
  const { start: canScrollUp } = useMessageScrollerScrollable();
  // A thread opens at its end, but reads as being at the top until it gets there. That moment must not load anything.
  const [leftTheTop, setLeftTheTop] = useState(false);
  if (canScrollUp && !leftTheTop) {
    setLeftTheTop(true);
  }

  // Each arrival at the top mounts the loader again, so one visit loads one page.
  if (canScrollUp || !hasOlder || !leftTheTop) {
    return null;
  }

  return <LoadMessages onLoad={onLoad} />;
}

/** Shows more of a search result's part of the thread when the operator reaches its top or its end. */
function SearchWindowLoader({
  edge,
  hasMore,
  onLoad,
}: {
  edge: "start" | "end";
  hasMore: boolean;
  onLoad: () => void;
}) {
  const scrollable = useMessageScrollerScrollable();

  // Each arrival at the edge mounts the loader again, so one visit loads one page.
  if (scrollable[edge] || !hasMore) {
    return null;
  }

  return <LoadMessages onLoad={onLoad} />;
}

/** Loads messages when it mounts, so each mount loads one page. */
function LoadMessages({ onLoad }: { onLoad: () => void }) {
  useMountEffect(onLoad);

  return null;
}

/** Ends the fade of a swapped message list once the browser painted the list hidden, so the fade has a start. */
function EndListFade({ onEnded }: { onEnded: () => void }) {
  useMountEffect(() => {
    // A frame callback runs before that frame paints, so the second one comes after the hidden list is on screen.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(onEnded);
    });

    return () => cancelAnimationFrame(frame);
  });

  return null;
}

/** Scrolls the thread to its end when it mounts, such as when the operator leaves a search result's part of the thread. */
function ScrollToEnd({ onScrolled }: { onScrolled: () => void }) {
  const { scrollToEnd } = useMessageScroller();

  useMountEffect(() => {
    scrollToEnd();
    onScrolled();
  });

  return null;
}

/** How long a message that the search opened keeps the mark that tints its bubble. It matches the fade in the styles. */
const JUMP_HIGHLIGHT_MS = 1200;

/**
 * Scrolls the thread to a message as soon as the scroller has it, then reports that it did. It
 * scrolls once per mount, so the caller keys it by the message.
 */
function ScrollToMessage({ messageId, onScrolled }: { messageId: string; onScrolled: () => void }) {
  const { scrollToMessage } = useMessageScroller();
  const reportScrolled = useEffectEvent(onScrolled);

  useMountEffect(() => {
    let frame = 0;
    const scrollWhenReady = () => {
      if (scrollToMessage(messageId, { align: "center" })) {
        reportScrolled();
      } else {
        frame = requestAnimationFrame(scrollWhenReady);
      }
    };

    frame = requestAnimationFrame(scrollWhenReady);

    return () => cancelAnimationFrame(frame);
  });

  return null;
}

/** Draws a bot's reply. Its chips name bots, so it renders again when the bots change. */
function BotReply({
  message,
  grows,
  known,
  bots,
}: {
  message: ThreadMessage;
  /** The reply arrived live, so it grows out of the activity bubble. */
  grows: boolean;
  known: KnownNames;
  bots: ReadonlyArray<BotSummary>;
}) {
  const pullRequests = pullRequestsIn(message.text);

  return (
    <>
      <FromBot>
        <div ref={grows ? growFromActivity : undefined} className="relative">
          {grows && (
            <span className="absolute top-0 left-0">
              <ActivityRow emoji={THINKING_EMOJI} />
            </span>
          )}
          <div>
            <Markdown botId={message.botId} references={{ known, bots }}>
              {message.text}
            </Markdown>
          </div>
        </div>
      </FromBot>
      {/* Each pull request that the reply links to gets a row under it. */}
      {pullRequests.length > 0 && (
        <div className="mt-1.5 flex flex-col gap-1.5">
          {pullRequests.map((ref) => (
            <PullRequestRow
              key={`${ref.owner}/${ref.repo}#${ref.number}`}
              botId={message.botId}
              pullRef={ref}
            />
          ))}
        </div>
      )}
    </>
  );
}

/** Keeps local image preview URLs alive while the sent message stays mounted, then revokes them on unmount. */
function RetainSentPreviews({ messageId }: { messageId: string }) {
  useMountEffect(() => retainSentPreviews(messageId));

  return null;
}

/** The states that show under a message. A message on its way shows none. */
const RECEIPT_LABELS = [
  ["delivered", "Delivered"],
  ["seen", "Seen"],
] as const;

/**
 * Tells under a message whether the bot has it. Both labels share one line that is there from the
 * start, so a new state fades in over the old one and never moves the thread.
 */
function ReceiptLabel({ receipt }: { receipt: Receipt }) {
  return (
    <MessageFooter className="-mt-1.5 grid justify-items-end px-3.5 leading-4 font-normal">
      {RECEIPT_LABELS.map(([state, label]) => (
        <span
          key={state}
          aria-hidden={receipt !== state}
          className={`col-start-1 row-start-1 transition-opacity duration-200 ease-out ${receipt === state ? "" : "opacity-0"}`}
        >
          {label}
        </span>
      ))}
    </MessageFooter>
  );
}

/**
 * Draws a message from the operator, or from another sender that writes on the operator's side.
 * Its chips name bots, so it renders again when the bots change.
 */
function OperatorMessage({
  message,
  sending,
  receipt,
  sent,
  known,
  bots,
}: {
  message: ThreadMessage;
  sending: boolean;
  receipt: Receipt | undefined;
  sent: SentMessage | undefined;
  known: KnownNames;
  bots: ReadonlyArray<BotSummary>;
}) {
  return (
    <Message align="end">
      <MessageContent>
        {sent !== undefined && <RetainSentPreviews messageId={message.id} />}
        {SENDER_LABELS[message.role] !== undefined && (
          <MessageHeader className="justify-end">{SENDER_LABELS[message.role]}</MessageHeader>
        )}
        {message.replyTo !== undefined && (
          // The line sits closer to what it belongs to than the parts of the message sit to each other.
          <MessageHeader className="-mb-1.5 justify-end gap-1.5 px-3.5 leading-4">
            <CornerDownRightIcon className="size-3.5 shrink-0" />
            <span className="truncate">{replyQuote(message.replyTo)}</span>
          </MessageHeader>
        )}
        <MessageAttachments
          message={message}
          previews={sent?.files.map((file) => file.previewUrl) ?? []}
          sending={sending}
        />
        {/* A message can be files only. */}
        {message.text !== "" && (
          <Bubble
            align="end"
            variant={SENDER_LABELS[message.role] === undefined ? "default" : "outline"}
          >
            {/**
             * Streamdown colors links with the primary color, which is the color of this bubble. A code
             * block keeps the page's text color, so it gets the page's background to stay readable.
             */}
            {/* The operator's bubble is blue in both themes, so its chips, links and inline code get their own colors. */}
            <BubbleContent
              className={`${BUBBLE} [&_[data-slot=code-block]]:bg-background [&_[data-streamdown=link]]:text-current ${SENDER_LABELS[message.role] === undefined ? OPERATOR_BUBBLE_TONES : ""}`}
            >
              <Markdown botId={message.botId} references={{ known, bots }} typed>
                {message.text}
              </Markdown>
            </BubbleContent>
          </Bubble>
        )}
        {receipt !== undefined && <ReceiptLabel receipt={receipt} />}
      </MessageContent>
    </Message>
  );
}

/**
 * Draws a message from another bot on the operator's side, under the sender's character and name.
 * Its outline keeps it apart from the operator's own blue bubbles. A bot on a linked server has no
 * character here, because this server does not know its look.
 */
function OtherBotMessage({
  message,
  showsHeader,
  known,
  bots,
}: {
  message: ThreadMessage;
  /** The message starts a run from this sender. A message in the run sits under the first one, as in a group chat. */
  showsHeader: boolean;
  known: KnownNames;
  bots: ReadonlyArray<BotSummary>;
}) {
  const parts = botMessageParts(message.text);
  const sender = bots.find((bot) => parts?.server === undefined && bot.name === parts?.name);

  return (
    <Message align="end">
      <MessageContent className="gap-1">
        {parts !== null && showsHeader && (
          <MessageHeader className="justify-end gap-1 px-3.5 leading-4">
            {sender !== undefined && (
              <Character shape={sender.shape} color={sender.color} size={16} still />
            )}
            <span className="truncate">
              {parts.name}
              {parts.server !== undefined && (
                <span className="font-normal"> on {parts.server}</span>
              )}
            </span>
          </MessageHeader>
        )}
        <Bubble align="end" variant="outline">
          <BubbleContent className={BUBBLE}>
            <Markdown botId={message.botId} references={{ known, bots }} typed showsMedia>
              {parts?.text ?? message.text}
            </Markdown>
          </BubbleContent>
        </Bubble>
      </MessageContent>
    </Message>
  );
}

/**
 * Draws one message of the thread. It is a component of its own, so that a live event that leaves
 * the message as it was does not render its Markdown again, however long the thread is.
 */
function ThreadItem({
  message,
  previous,
  enter,
  sending,
  receipt,
  sent,
  highlighted,
  known,
  bots,
}: {
  message: ThreadMessage;
  /** The shown message above it, which decides the time label and the spacing. */
  previous: ThreadMessage | undefined;
  /** The class that eases a message in that arrived live, or nothing. */
  enter: string;
  /** The server has not stored the message yet. */
  sending: boolean;
  /** What became of the message. Only the newest message of the operator shows it. */
  receipt: Receipt | undefined;
  /** The operator's copy of a message sent from this window, with the previews of its files. */
  sent: SentMessage | undefined;
  /** The search opened the thread at this message. */
  highlighted: boolean;
  known: KnownNames;
  bots: ReadonlyArray<BotSummary>;
}) {
  const showsTime = showsTimeLabel(message, previous);
  // Messages from the same sender sit close together. A change of sender gets more room.
  const changesSender =
    previous !== undefined && messageSender(previous) !== messageSender(message);
  // A reply starts a new group, because it goes back to an earlier message.
  const startsGroup = changesSender || (previous !== undefined && message.replyTo !== undefined);

  // A compaction or a settings change is no message but a divider: the bot works differently after it.
  if (message.role === "compact" || message.role === "settings") {
    return (
      <MessageScrollerItem messageId={message.id} className={`py-3 ${enter}`}>
        <p className="flex items-center gap-3 text-[0.6875rem] text-muted-foreground before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border">
          {message.text}
        </p>
      </MessageScrollerItem>
    );
  }

  if (isEmptyTrace(message)) {
    return null;
  }

  // A live reply grows out of the activity bubble in its place, so it does not ease in as a new item.
  const grows = enter !== "" && message.role === "assistant";

  return (
    <MessageScrollerItem
      messageId={message.id}
      data-jumped={highlighted || undefined}
      className={`${startsGroup && !showsTime ? "pt-3" : ""} ${grows ? "" : enter}`}
    >
      {showsTime && (
        <p className="py-3 text-center text-[0.6875rem] text-muted-foreground">
          {formatClock(message.createdAt)}
        </p>
      )}

      {/* What the bot looked at, such as a design, still shows in the thread. */}
      {message.role === "trace" && <MessageAttachments message={message} />}
      {message.role === "assistant" && (
        <BotReply message={message} grows={grows} known={known} bots={bots} />
      )}
      {message.role === "bot" && (
        <OtherBotMessage
          message={message}
          showsHeader={previous === undefined || changesSender}
          known={known}
          bots={bots}
        />
      )}
      {messageSender(message) === "operator" && (
        <OperatorMessage
          message={message}
          sending={sending}
          receipt={receipt}
          sent={sent}
          known={known}
          bots={bots}
        />
      )}
    </MessageScrollerItem>
  );
}

export function Chat({
  botId,
  botName,
  justCreated = false,
  jumpTo,
  jumpSequence,
  onJumped,
  onOpenScreen,
}: {
  botId: BotId;
  botName: string;
  /** The operator just created the bot, so the caret starts in its instructions and not in the composer. */
  justCreated?: boolean;
  /** A message to scroll to, such as one that the search found. */
  jumpTo?: string | undefined;
  /** The place of `jumpTo` in the thread, so an old message can open with only the messages around it. */
  jumpSequence?: number | undefined;
  /** Reports that the thread scrolled to `jumpTo`, so the page can forget it. */
  onJumped?: () => void;
  /** Opens the bot's screen in the take-over window. */
  onOpenScreen: () => void;
}) {
  // The open conversation is read, even while the window is in the background, so the bot does not turn unread.
  useMountEffect(() => client.viewBot(botId, windowFocused));
  /**
   * After the app starts again, the thread resumes from its cached messages. A cache that is too old
   * to resume from stays here instead, and shows until the server sends the latest page.
   */
  const [cached] = useState(() => {
    const store = client.thread(botId);
    if (store.get().synced || store.get().lastSequence > 0) {
      return null;
    }

    const cache = readCachedThread(botId);
    if (cache === null || client.seedThread(botId, cache.messages, cache.savedAt)) {
      return null;
    }

    return cache.messages;
  });
  const thread = useStore(client.thread(botId));
  const messages = thread.synced || cached === null ? thread.messages : cached;
  const sentHere = useStore(sentMessages).filter((sent) => sent.botId === botId);
  const unconfirmed = unconfirmedMessages(sentHere, messages);
  const sendingIds = new Set(unconfirmed.map((sent) => sent.id));
  // The sent messages that the server has not stored yet follow its messages, so the sync and the cache never see them.
  const shownMessages = [...messages, ...unconfirmed.map(toThreadMessage)];
  const newestSent = newestReceipt(
    shownMessages,
    thread.live.status,
    sendingIds,
    useStore(sentMidTurn),
  );
  // The messages that the thread shows first stay still. Only later ones that arrive live ease in.
  const [shownThrough, setShownThrough] = useState(
    thread.synced
      ? thread.lastSequence
      : (cached?.at(-1)?.sequence ?? (thread.lastSequence || null)),
  );

  if (shownThrough === null && thread.synced) {
    setShownThrough(thread.lastSequence);
  }

  // Only a thread with nothing to show yet fades in. A thread in memory or in the cache is there at once.
  const [loadsLate] = useState(!thread.synced && cached === null && thread.messages.length === 0);
  const { live } = thread;
  const composer = useRef<{ focus(): void }>(null);
  // A thread without messages asks for the instructions. The first message fades it out.
  const empty = thread.synced && shownMessages.length === 0;
  const [emptyShown, setEmptyShown] = useState(false);
  if (empty && !emptyShown) {
    setEmptyShown(true);
  }

  const server = useBotServer(botId);
  // An offline server sends no history, so a thread with nothing in memory or in the cache says why it stays empty.
  const offlineEmpty = server.offline && !thread.synced && messages.length === 0;
  const [offlineShown, setOfflineShown] = useState(false);
  if (offlineEmpty && !offlineShown) {
    setOfflineShown(true);
  }

  const [shownCount, setShownCount] = useState(MESSAGES_PER_PAGE);
  const firstShown = Math.max(0, messages.length - shownCount);
  // The thread holds only the pages that it loaded. The first message of a thread has sequence 1.
  const hasOlderOnServer = thread.synced && (messages[0]?.sequence ?? 1) > 1;

  // The synced thread is the one to show at the next start.
  useMountEffect(() => {
    const store = client.thread(botId);
    let saved: typeof thread.messages | undefined;
    const save = () => {
      const { synced, messages } = store.get();

      if (synced && messages !== saved) {
        saved = messages;
        saveCachedThread(botId, messages);
      }
    };

    save();

    return store.subscribe(save);
  });

  const showOlder = async () => {
    // The page is not in memory yet, so the server sends it first.
    if (firstShown === 0) {
      await client.loadOlderMessages(botId);
    }

    setShownCount((count) => count + MESSAGES_PER_PAGE);
  };
  const [highlightedId, setHighlightedId] = useState<string>();

  const jumpIndex =
    jumpTo === undefined || !thread.synced
      ? -1
      : messages.findIndex((message) => message.id === jumpTo);

  // A search result opens the thread at its message. An older message first needs enough pages on screen.
  const [pagedJumpIndex, setPagedJumpIndex] = useState(-1);
  if (jumpIndex !== pagedJumpIndex) {
    setPagedJumpIndex(jumpIndex);

    const pagesNeeded = Math.ceil((messages.length - jumpIndex) / MESSAGES_PER_PAGE);

    if (jumpIndex >= 0 && pagesNeeded * MESSAGES_PER_PAGE > shownCount) {
      setShownCount(pagesNeeded * MESSAGES_PER_PAGE);
    }
  }

  /**
   * The part of the thread around an old search result, while the operator reads it. The thread holds
   * only its latest messages, so the chat shows this part in their place, and it grows as the
   * operator scrolls. Once it reaches the thread's messages, the newer ones follow it up to the live end.
   */
  const [searchWindow, setSearchWindow] = useState<ReadonlyArray<ThreadMessage> | null>(null);
  const jumpInWindow = searchWindow?.some((message) => message.id === jumpTo) ?? false;
  const opensWindow =
    thread.synced &&
    jumpTo !== undefined &&
    jumpSequence !== undefined &&
    jumpIndex < 0 &&
    !jumpInWindow;
  const windowStart = searchWindow?.[0];
  const windowEnd = searchWindow?.at(-1);
  const windowJoined =
    windowEnd !== undefined &&
    (messages[0] === undefined || windowEnd.sequence + 1 >= messages[0].sequence);
  // The operator leaves the window with the arrow button or by sending, and the thread then returns to its end.
  const [returnsToEnd, setReturnsToEnd] = useState(false);

  // A search result that the thread already holds opens there, as before.
  if (searchWindow !== null && jumpIndex >= 0) {
    setSearchWindow(null);
  }

  // The list swaps all its messages when the window opens or closes, so it fades in instead of changing in one frame.
  const showsWindow = searchWindow !== null;
  const [showedWindow, setShowedWindow] = useState(showsWindow);
  const [listFading, setListFading] = useState(false);
  if (showsWindow !== showedWindow) {
    setShowedWindow(showsWindow);
    setListFading(true);
  }

  let listed: ReadonlyArray<ThreadMessage> = shownMessages;
  let firstListed = firstShown;

  if (searchWindow !== null) {
    firstListed = 0;
    listed = windowJoined
      ? [
          ...searchWindow,
          ...shownMessages.filter((message) => message.sequence > windowEnd.sequence),
        ]
      : searchWindow;
  }

  const openWindow = async (sequence: number) => {
    const [before, fromHit] = await Promise.all([
      client.readMessages(botId, { beforeSequence: sequence }, MESSAGES_AROUND_JUMP),
      client.readMessages(botId, { afterSequence: sequence - 1 }, MESSAGES_AROUND_JUMP + 1),
    ]);

    setSearchWindow([...before, ...fromHit]);
  };

  /** Adds the page before the window. A page that comes after the window closed or grew there is dropped, so no message shows twice. */
  const showEarlierInWindow = async (first: ThreadMessage) => {
    const earlier = await client.readMessages(
      botId,
      { beforeSequence: first.sequence },
      MESSAGES_PER_PAGE,
    );

    setSearchWindow((current) => (current?.[0] === first ? [...earlier, ...current] : current));
  };

  /** Adds the page after the window, with the same guard as the page before it. */
  const showLaterInWindow = async (last: ThreadMessage) => {
    const later = await client.readMessages(
      botId,
      { afterSequence: last.sequence },
      MESSAGES_PER_PAGE,
    );

    setSearchWindow((current) => (current?.at(-1) === last ? [...current, ...later] : current));
  };

  const leaveWindow = () => {
    setSearchWindow(null);
    setReturnsToEnd(true);
  };

  const skills = useStore(client.skills(botId));
  const bots = useStore(client.bots);
  const projects = useStore(client.projects);
  const bot = bots.find((candidate) => candidate.id === botId);
  /**
   * The names and characters that the chips in the messages show. The bot summaries change with
   * every message and status, so the references change only when a name or a character does. The
   * messages then stay as they are while a bot works.
   */
  const mentionedBots = botsByMention(bots, projects, bot?.projectId ?? null);
  const referencesKey = JSON.stringify([
    skills.map((skill) => skill.name),
    mentionedBots.map((bot) => [bot.name, bot.shape, bot.color]),
  ]);
  const currentReferences = () => ({
    key: referencesKey,
    known: knownNames(
      skills.map((skill) => skill.name),
      mentionedBots.map((bot) => bot.name),
    ),
    bots: mentionedBots,
  });
  const [references, setReferences] = useState(currentReferences);
  if (references.key !== referencesKey) {
    setReferences(currentReferences());
  }

  const runningStep = live.steps.findLast((step) => step.status === "running");
  // The activity bubble mounts again under each new message, so it enters as a new bubble.
  const lastShown = listed.findLast((message) => !isEmptyTrace(message));
  const thinking = live.status === "working" && runningStep === undefined;
  // The login card keeps the last request while it leaves, so it does not vanish at once.
  const [shownLogin, setShownLogin] = useState(live.loginRequest);
  if (live.loginRequest !== null && live.loginRequest !== shownLogin) {
    setShownLogin(live.loginRequest);
  }

  const loginLeaving = live.loginRequest === null;
  const credentialRequest = live.credentialRequest ?? null;
  // The password card leaves in the same way.
  const [shownCredentials, setShownCredentials] = useState(credentialRequest);
  if (credentialRequest !== null && credentialRequest !== shownCredentials) {
    setShownCredentials(credentialRequest);
  }

  const credentialsLeaving = credentialRequest === null;
  // The running turn belongs at the live end, so an old part of the thread does not show it.
  const showsLive = searchWindow === null || windowJoined;

  /**
   * Eases in a message that arrived live while the thread was on screen. The messages that a new
   * subscription replays, such as the ones a hidden window missed, appear at once with the rest.
   */
  const entrance = (sequence: number) => {
    if (shownThrough === null || sequence <= shownThrough || sequence <= thread.replayedThrough) {
      return "";
    }

    return ENTER;
  };

  return (
    <>
      {/* No item is a scroll anchor: the thread follows its end, so a request from the bot is always in view. A search result away from the live end stays still. */}
      <MessageScrollerProvider
        autoScroll={searchWindow === null || windowJoined}
        defaultScrollPosition="end"
      >
        {/**
         * A thread that loads stays hidden until its history is in, then fades in once, complete and at its end.
         * The thread runs under the floating header and fades out there. The fade sits here, because the
         * viewport's own mask is the fade at the bottom, which shows while the thread is not at its end.
         */}
        <MessageScroller
          className={`flex-1 [mask-image:linear-gradient(to_bottom,transparent_4.25rem,black_5.5rem)] ${loadsLate ? "transition-opacity duration-150 ease-out" : ""} ${thread.synced || cached !== null || thread.messages.length > 0 || offlineShown ? "" : "opacity-0"}`}
        >
          {searchWindow === null && (
            <OlderMessagesLoader
              hasOlder={firstShown > 0 || hasOlderOnServer}
              onLoad={() => void showOlder()}
            />
          )}
          {opensWindow && (
            <LoadMessages key={jumpTo} onLoad={() => void openWindow(jumpSequence)} />
          )}
          {/* The window grows only after it scrolled to the search result, so the first view stays around it. */}
          {windowStart !== undefined && jumpTo === undefined && (
            <>
              <SearchWindowLoader
                edge="start"
                hasMore={windowStart.sequence > 1}
                onLoad={() => void showEarlierInWindow(windowStart)}
              />
              {windowEnd !== undefined && !windowJoined && (
                <SearchWindowLoader
                  edge="end"
                  hasMore
                  onLoad={() => void showLaterInWindow(windowEnd)}
                />
              )}
            </>
          )}
          {returnsToEnd && <ScrollToEnd onScrolled={() => setReturnsToEnd(false)} />}
          {listFading && <EndListFade onEnded={() => setListFading(false)} />}
          {jumpTo !== undefined && (jumpIndex >= firstShown || jumpInWindow) && (
            <ScrollToMessage
              key={jumpTo}
              messageId={jumpTo}
              onScrolled={() => {
                setHighlightedId(jumpTo);
                setTimeout(
                  () => setHighlightedId((current) => (current === jumpTo ? undefined : current)),
                  JUMP_HIGHLIGHT_MS,
                );
                onJumped?.();
              }}
            />
          )}
          {/* The top padding clears the floating header. A short fade at the bottom only hints that the thread goes on. */}
          <MessageScrollerViewport
            preserveScrollOnPrepend
            className={`scroll-fade-b-6 ${listFading ? "opacity-0 motion-reduce:opacity-100" : "transition-opacity duration-150 ease-out motion-reduce:transition-none"}`}
          >
            <MessageScrollerContent className="mx-auto w-full max-w-[calc(var(--chat-content-max-width)+2rem)] gap-1 px-4 pt-22 pb-3">
              {listed.slice(firstListed).map((message, offset) => {
                // The full history still decides the time labels and the spacing at the first shown message.
                const previous = listed
                  .slice(0, firstListed + offset)
                  .findLast((candidate) => !isEmptyTrace(candidate));
                const enter = entrance(message.sequence);

                return (
                  <ThreadItem
                    key={message.id}
                    message={message}
                    previous={previous}
                    enter={enter}
                    sending={sendingIds.has(message.id)}
                    receipt={message.id === newestSent?.messageId ? newestSent.receipt : undefined}
                    sent={sentHere.find((candidate) => candidate.id === message.id)}
                    highlighted={highlightedId === message.id}
                    known={references.known}
                    bots={references.bots}
                  />
                );
              })}

              {showsLive && (
                <Activity
                  key={lastShown?.id}
                  working={live.steps.length > 0 || thinking}
                  emoji={runningStep ? STEP_EMOJI[runningStep.kind ?? "tool"] : THINKING_EMOJI}
                  label={runningStep?.title ?? "Thinking"}
                  afterReply={lastShown?.role === "assistant"}
                  changesSender={lastShown !== undefined && messageSender(lastShown) !== "this bot"}
                />
              )}

              {showsLive &&
                live.approvals.map((approval) => (
                  <MessageScrollerItem
                    key={approval.id}
                    messageId={approval.id}
                    className={`pt-3 ${ENTER}`}
                  >
                    <Approval botId={botId} approval={approval} />
                  </MessageScrollerItem>
                ))}

              {showsLive && shownCredentials !== null && (
                <MessageScrollerItem messageId={shownCredentials.id} className={`pt-3 ${ENTER}`}>
                  <div
                    inert={credentialsLeaving}
                    onTransitionEnd={(event) =>
                      event.target === event.currentTarget &&
                      credentialsLeaving &&
                      setShownCredentials(null)
                    }
                    className={`transition-[opacity,translate] duration-200 ease-out ${credentialsLeaving ? "translate-y-2 opacity-0 motion-reduce:translate-y-0" : ""}`}
                  >
                    <FromBot>
                      <CredentialCard
                        key={shownCredentials.id}
                        botId={botId}
                        botName={botName}
                        request={shownCredentials}
                        onOpenScreen={onOpenScreen}
                      />
                    </FromBot>
                  </div>
                </MessageScrollerItem>
              )}

              {/* The password card brings a takeover along for older clients, which the card replaces here. */}
              {showsLive && live.handoff !== null && credentialRequest === null && (
                <MessageScrollerItem messageId={live.handoff.id} className={`pt-3 ${ENTER}`}>
                  <FromBot>
                    <p className="font-medium">Take over {botName}'s screen</p>
                    <p className="mt-1 text-sm text-muted-foreground">{live.handoff.reason}</p>
                    <div className="mt-4 flex flex-wrap gap-2">
                      <Button onClick={onOpenScreen}>Open screen</Button>
                      <Button
                        variant="outline"
                        onClick={() => client.resolveHandoff(botId, live.handoff!.id)}
                      >
                        I am done
                      </Button>
                    </div>
                  </FromBot>
                </MessageScrollerItem>
              )}

              {showsLive && shownLogin !== null && bot !== undefined && (
                <MessageScrollerItem messageId={shownLogin.id} className={`pt-3 ${ENTER}`}>
                  <div
                    inert={loginLeaving}
                    onTransitionEnd={(event) =>
                      event.target === event.currentTarget && loginLeaving && setShownLogin(null)
                    }
                    className={`transition-[opacity,translate] duration-200 ease-out ${loginLeaving ? "translate-y-2 opacity-0 motion-reduce:translate-y-0" : ""}`}
                  >
                    <LoginRequestCard botId={botId} target={bot} request={shownLogin} />
                  </div>
                </MessageScrollerItem>
              )}
            </MessageScrollerContent>
          </MessageScrollerViewport>
          <MessageScrollerButton
            onClick={(event) => {
              // The latest messages are not on screen, so the thread first shows them, then scrolls to its end.
              if (searchWindow !== null) {
                event.preventDefault();
                leaveWindow();
              }
            }}
          />
          {emptyShown && bot !== undefined && (
            <div
              inert={!empty}
              onTransitionEnd={(event) =>
                event.target === event.currentTarget && !empty && setEmptyShown(false)
              }
              className={`absolute inset-0 flex items-center justify-center px-4 pt-22 pb-3 transition-opacity duration-200 ease-out ${empty ? "" : "opacity-0"}`}
            >
              <EmptyThread
                bot={bot}
                focusOnOpen={justCreated}
                onDone={() => composer.current?.focus()}
              />
            </div>
          )}
          {offlineShown && bot !== undefined && (
            <div
              inert={!offlineEmpty}
              onTransitionEnd={(event) =>
                event.target === event.currentTarget && !offlineEmpty && setOfflineShown(false)
              }
              className={`absolute inset-0 flex items-center justify-center px-4 pt-22 pb-3 transition-opacity duration-200 ease-out ${offlineEmpty ? "" : "opacity-0"}`}
            >
              <div className="flex w-full max-w-[520px] flex-col text-center">
                <Character
                  shape={bot.shape}
                  color={bot.color}
                  mood="idle"
                  size={96}
                  className="mb-3.5 self-center opacity-50"
                />
                <h2 className="mb-1 text-xl font-semibold tracking-[-0.01em]">{bot.name}</h2>
                <p className="mx-auto flex items-center gap-1.5 text-sm text-muted-foreground">
                  <MonitorOffIcon className="size-3.5" />
                  {runsOnText(server)}
                </p>
              </div>
            </div>
          )}
        </MessageScroller>

        {/* The composer sits inside the provider, so that sending can make the thread follow its end again. */}
        <Composer
          ref={composer}
          botId={botId}
          botName={botName}
          status={live.status}
          autoFocus={!justCreated}
          onSend={() => {
            if (searchWindow !== null) {
              leaveWindow();
            }
          }}
        />
      </MessageScrollerProvider>
    </>
  );
}
