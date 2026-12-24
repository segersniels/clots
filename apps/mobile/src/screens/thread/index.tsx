import {
  botsByMention,
  knownNames,
  newestReceipt,
  replyTargetOf,
  unconfirmedMessages,
} from "@clots/client-runtime";
import type { BotSummary, Message as ThreadMessage, ReplyTarget } from "@clots/contracts";
import * as Crypto from "expo-crypto";
import { ArrowDown } from "lucide-react-native";
import { type ComponentRef, useRef, useState } from "react";
import { useHeaderHeight } from "expo-router/react-navigation";
import { LinearGradient } from "expo-linear-gradient";
import { Pressable, StyleSheet, View, type FlatList } from "react-native";
import { GestureDetector, useTapGesture } from "react-native-gesture-handler";
import {
  KeyboardAvoidingView,
  KeyboardController,
  KeyboardStickyView,
} from "react-native-keyboard-controller";
import Animated, {
  ReduceMotion,
  useAnimatedReaction,
  useAnimatedRef,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { runOnUISync, scheduleOnRN } from "react-native-worklets";

import { GlassSurface } from "@/components/ui/glass-surface";
import { BlurTarget } from "@/components/ui/header-blur";
import { TopFade } from "@/components/ui/scroll-fade";
import { useBotServer } from "@/hooks/use-bot-server";
import { useCssVariable } from "@/hooks/use-css-variable";
import { useMountEffect } from "@/hooks/use-mount-effect";
import { useStore } from "@/hooks/use-store";
import type { ReferenceFieldHandle } from "@/components/ui/reference-field";
import { showOpenBot } from "@/components/bot-notifications";
import { appFocused } from "@/utils/app-focus";
import type { Server } from "@/utils/server";
import { translucent } from "@/utils/translucent";

import { CardSlot } from "./card-slot";
import { Composer, HEIGHT_SPRING } from "./composer";
import { EmptyThread } from "./empty-thread";
import { readAsBase64, type DraftFile } from "./draft-files";
import { OfflineThread } from "./offline-thread";
import { ReplyHeader, ReplyScreen, useReplyScreen } from "./reply-screen";
import { StopLine } from "./stop-line";
import { TASK_LINE_MS, TaskLine } from "./task-line";
import {
  ACTIVITY_SPACE_CLOSES,
  BUBBLE_GROWS,
  MessageSettle,
  settles,
  ThreadItem,
  threadRows,
} from "./thread-item";
import { NamePillPress, TITLE_OVERHANG } from "./thread-header";

/** Closes the keyboard and takes the focus from the composer. */
const dismissKeyboard = () => void KeyboardController.dismiss();

/** A message that the operator sent from this phone, until the server's copy takes its place. */
interface SentMessage {
  readonly id: string;
  readonly text: string;
  readonly createdAt: number;
  readonly replyTo?: ReplyTarget;
  /** The bot was in the middle of a turn, so it takes the message at its next step. */
  readonly midTurn: boolean;
}

/** The space between the dock and the keyboard or the edge of the screen, and between the dock and the newest message. */
const DOCK_GAP = 8;

/** The height over which the messages fade out behind the message field, or above the task line. */
const DOCK_FADE = 24;

/** How far from the newest message the thread is before the button that goes back there shows. */
const JUMP_DISTANCE = 240;

/** Shows the conversation with one bot: its messages, what it does now, and the field to answer it. */
export function Thread({ server: { origin, client }, bot }: { server: Server; bot: BotSummary }) {
  const thread = useStore(client.thread(bot.id));
  const skills = useStore(client.skills(bot.id));
  const bots = useStore(client.bots);
  const projects = useStore(client.projects);
  const mentionedBots = botsByMention(bots, projects, bot.projectId);
  const references = {
    known: knownNames(
      skills.map((skill) => skill.name),
      mentionedBots.map((other) => other.name),
    ),
    bots: mentionedBots,
  };
  const botServer = useBotServer(bot.id);
  const field = useRef<ReferenceFieldHandle>(null);
  // An older server would drop the quote, and an offline one takes no message.
  const canReply = !botServer.offline && client.serverOfBot(bot.id)?.info?.replies === true;
  const [sent, setSent] = useState<ReadonlyArray<SentMessage>>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  // The row of the message that the operator selects text in.
  const [selectingIn, setSelectingIn] = useState<string>();
  const [dockHeight, setDockHeight] = useState(0);
  const reply = useReplyScreen(dockHeight);
  const replying = reply.replyTo !== undefined && !reply.closing;
  const [cardSlotHeight, setCardSlotHeight] = useState(0);
  const [taskLineHeight, setTaskLineHeight] = useState(0);
  // The task line and a card each take their height and the gap below them. Without them, there is no gap to add.
  const taskRoom = taskLineHeight > 0 ? taskLineHeight + DOCK_GAP : 0;
  const cardRoom = cardSlotHeight > 0 ? cardSlotHeight + DOCK_GAP : 0;
  const roomOverField = taskRoom + cardRoom;
  const listInset = dockHeight + roomOverField + DOCK_GAP;
  // The messages go behind the message field and fade out there. The task line has no surface, so they fade out above it.
  const dockCover = taskRoom > 0 ? dockHeight + taskRoom + DOCK_GAP / 2 + DOCK_FADE : dockHeight;
  const animatedRoom = useSharedValue(0);
  const animatedRoomStyle = useAnimatedStyle(() => ({ paddingBottom: animatedRoom.get() }));

  /**
   * More room comes at once, so a card never shows over a message. Less room comes with a spring, so
   * the thread does not jump when a card leaves.
   */
  useAnimatedReaction(
    () => roomOverField,
    (room) => {
      if (room > animatedRoom.get()) {
        animatedRoom.set(room);

        return;
      }

      animatedRoom.set(withSpring(room, HEIGHT_SPRING));
    },
  );

  const insets = useSafeAreaInsets();
  const dockTarget = useSharedValue(0);
  const animatedDock = useSharedValue(0);
  const animatedDockStyle = useAnimatedStyle(() => ({
    paddingBottom: animatedDock.get() + DOCK_GAP,
  }));
  const overDockStyle = useAnimatedStyle(() => ({ bottom: animatedDock.get() + DOCK_GAP }));
  const fieldSent = useSharedValue(false);

  /**
   * Moves the thread with the message field while the text in it grows or shrinks. A line of the
   * field is as high as a line of a message, so without motion each line lands where the last one
   * stood, and the text of the message seems to change. A send shrinks the field at once, or the new
   * message would start too high and slide down.
   */
  const moveWithDock = (height: number) => {
    "worklet";

    // The field starts the move, and the layout reports the same height again a moment later.
    if (Math.abs(height - dockTarget.get()) < 1) {
      return;
    }

    const opens = dockTarget.get() === 0;
    const grows = height > dockTarget.get();
    dockTarget.set(height);

    // After a send, the field shrinks in more than one step. It grows again only for the next message.
    if (grows) {
      fieldSent.set(false);
    }

    animatedDock.set(opens || fieldSent.get() ? height : withSpring(height, HEIGHT_SPRING));
  };

  useAnimatedReaction(() => dockHeight, moveWithDock);
  const headerHeight = useHeaderHeight();
  const background = useCssVariable("--background");
  const foreground = useCssVariable("--foreground");
  const awayFromNewest = useSharedValue(0);
  const list = useAnimatedRef<FlatList<ThreadMessage>>();
  const messagesView = useRef<ComponentRef<typeof View>>(null);
  const [farFromNewest, setFarFromNewest] = useState(false);
  const farOnList = useSharedValue(false);
  // With less motion, the button only fades.
  const lessMotion = useReducedMotion();
  const jumpShown = farFromNewest && !pickerOpen && !replying;
  const jumpRests = farFromNewest || lessMotion;

  // The list is inverted, so an offset above zero means that the newest message is out of its place.
  const followScroll = useAnimatedScrollHandler((event) => {
    const away = event.contentOffset.y > 1 ? 1 : 0;
    if (away !== awayFromNewest.get()) {
      awayFromNewest.set(away);
    }

    // The screen hears of the distance only when it crosses the limit, not on each frame.
    const far = event.contentOffset.y > JUMP_DISTANCE;
    if (far !== farOnList.get()) {
      farOnList.set(far);
      scheduleOnRN(setFarFromNewest, far);
    }
  });

  /** The fade at the dock shows only while older messages are in view: the newest message rests clear of the dock. */
  const dockFadeStyle = useAnimatedStyle(() => ({
    opacity: withTiming(awayFromNewest.get(), {
      duration: 150,
      reduceMotion: ReduceMotion.System,
    }),
  }));
  const unconfirmed = unconfirmedMessages(sent, thread.messages);
  const sendingIds = new Set(unconfirmed.map((message) => message.id));
  const messages: ReadonlyArray<ThreadMessage> = [
    ...thread.messages,
    ...unconfirmed.map((message) => ({
      ...message,
      botId: bot.id,
      sequence: Number.POSITIVE_INFINITY,
      role: "user" as const,
      attachments: [],
      steps: [],
    })),
  ];
  /**
   * Keeps the newest stored message of the thread when it first loads. The messages after it come
   * while the thread is open, so only they come in with motion.
   */
  const [loadedUpTo, setLoadedUpTo] = useState<number | null>(null);
  if (loadedUpTo === null && thread.synced) {
    setLoadedUpTo(thread.messages.at(-1)?.sequence ?? 0);
  }

  // An offline server sends no thread, so a bot without saved messages tells why its thread is empty.
  const offlineEmpty = botServer.offline && messages.length === 0;
  // A thread with no messages asks for the instructions of the bot, once the server sent its state.
  const empty = thread.synced && messages.length === 0;
  // A new activity waits a moment under a new message, until `MessageSettle` marks the message settled.
  const [settledMessage, setSettledMessage] = useState<string>();
  const isSettled = (message: ThreadMessage) =>
    !settles(message) ||
    loadedUpTo === null ||
    message.sequence <= loadedUpTo ||
    message.id === settledMessage;

  const newestSent = newestReceipt(
    messages,
    thread.live.status,
    sendingIds,
    new Set(sent.filter((message) => message.midTurn).map((message) => message.id)),
  );
  const newestMessage = messages.at(-1);
  // An idle bot takes a message at once, so "Seen" waits for the message to settle, together with the activity.
  const seenWaits =
    newestSent?.receipt === "seen" &&
    newestMessage?.id === newestSent.messageId &&
    !isSettled(newestMessage);
  const receipt = seenWaits ? "delivered" : newestSent?.receipt;

  // The list is inverted, so its first row is the newest one, at the bottom.
  const newestFirst = threadRows(messages, thread.live, isSettled).toReversed();
  const newestRow = newestFirst[0];
  const settling =
    newestRow?.message && !isSettled(newestRow.message) ? newestRow.message : undefined;

  // Remembers the newest activity and the row under it, so the thread knows when a turn ended with no message.
  const [lastActivity, setLastActivity] = useState<{ key: string; follows: string | undefined }>();
  if (newestRow?.activity !== undefined && lastActivity?.key !== newestRow.key) {
    setLastActivity({ key: newestRow.key, follows: newestFirst[1]?.key });
  }

  const activityLeftEmpty = lastActivity !== undefined && newestRow?.key === lastActivity.follows;
  // The newest reply took the row of the activity a moment ago, and the bubble still grows.
  const activityBecomesReply = settling !== undefined && newestRow?.key === lastActivity?.key;

  /**
   * Picks how the rows move. They close the space of an activity that left with no message, and they
   * move with an activity that grows into its reply. A new row pushes them at once, so they do not
   * slide over it. With less motion, they always move at once.
   */
  let rowsMove: typeof BUBBLE_GROWS | undefined;
  if (activityLeftEmpty) {
    rowsMove = ACTIVITY_SPACE_CLOSES;
  } else if (activityBecomesReply) {
    rowsMove = BUBBLE_GROWS;
  }

  // The thread holds only the pages that it loaded. The first message of a thread has sequence 1.
  const hasOlder = thread.synced && (thread.messages[0]?.sequence ?? 1) > 1;

  // The open conversation is read, so the bot does not turn unread while the operator looks at it.
  useMountEffect(() => client.viewBot(bot.id, appFocused));

  /**
   * Reads the open bot, as the web client does: when it opens, and when a turn ends while it is
   * open. A bot that the operator marks unread keeps the mark, because its status does not change.
   */
  useMountEffect(() => {
    const openBot = () => client.bots.get().find((candidate) => candidate.id === bot.id);
    const initial = openBot() ?? bot;
    // Only mark read when the bot is actually unread so opening a read thread does not broadcast WatchBots.
    if (initial.unread) {
      void client.readBot(bot.id);
    }

    let previousStatus: BotSummary["status"] | undefined = initial.status;

    return client.bots.subscribe(() => {
      const current = openBot();
      const turnEnded = previousStatus !== "idle" && current?.status === "idle";
      previousStatus = current?.status;
      if (turnEnded && current?.unread === true) {
        void client.readBot(bot.id);
      }
    });
  });

  // The open app shows no banner for the conversation on the screen.
  useMountEffect(() => showOpenBot(bot.id));

  const send = async (text: string, files: ReadonlyArray<DraftFile>) => {
    const repliedTo = replying ? reply.replyTo?.message : undefined;
    const message = {
      id: Crypto.randomUUID(),
      text,
      createdAt: Date.now(),
      midTurn: thread.live.status !== "idle",
      ...(repliedTo !== undefined && { replyTo: replyTargetOf(repliedTo) }),
    };

    // The field already shrinks in the render of this send, and a normal write to a shared value comes after that.
    runOnUISync(() => {
      "worklet";
      fieldSent.set(true);
    });
    setSent((current) => [...current, message]);

    if (repliedTo !== undefined) {
      list.current?.scrollToOffset({ offset: 0, animated: false });
      void reply.close({ sent: true });
    }

    try {
      if (files.length > 0 && client.serverOfBot(bot.id)?.info?.binaryUploads === true) {
        // Upload raw file blobs over HTTP when the server supports binary uploads.
        const uploaded = await Promise.all(
          files.map(async (file) => {
            const response = await fetch(file.uri);
            const blob = await response.blob();

            return client.uploadAttachment(bot.id, blob, file.name, file.mediaType);
          }),
        );
        await client.sendMessage(
          bot.id,
          message.id,
          text,
          [],
          uploaded.map((attachment) => attachment.id),
          repliedTo?.id,
        );
      } else {
        // Older servers lack the binary upload route, so a file travels in the message as base64.
        const uploads = await Promise.all(
          files.map(async (file) => ({
            name: file.name,
            mediaType: file.mediaType,
            data: await readAsBase64(file),
          })),
        );
        await client.sendMessage(bot.id, message.id, text, uploads, undefined, repliedTo?.id);
      }
    } catch {
      // A failed send takes the message out of the thread again.
      setSent((current) => current.filter((other) => other.id !== message.id));
    }
  };

  /**
   * Closes the keyboard on a tap in the messages, and the composer then shrinks. The list does not
   * do this itself, because it only knows the text fields of React Native, and the composer is a
   * native view. A tap on a message still does what it does.
   */
  const closeKeyboard = useTapGesture({
    cancelsTouchesInView: false,
    onActivate: () => {
      "worklet";
      scheduleOnRN(dismissKeyboard);
    },
  });

  const closeReply = () => {
    field.current?.blur();
    void reply.close({ sent: false });
  };

  return (
    <View className="flex-1 bg-background" onTouchStart={() => setSelectingIn(undefined)}>
      {/* The header blur of Android reads the messages from this view. */}
      {/* The blur reads only what is inside the target, so the target needs the background of the page. */}
      <BlurTarget ref={messagesView} style={{ flex: 1, backgroundColor: background }}>
        {/**
         * The keyboard moves the whole list, and the padding changes once for each opening, so the list
         * has no new height on each frame. This view stays in an empty thread too: one that mounts
         * while the keyboard is open does not know that it has to move.
         */}
        <KeyboardAvoidingView
          behavior="translate-with-padding"
          /**
           * On iOS the screen starts under the header, so the header takes no room from it. The dock
           * hides its safe area room behind an open keyboard, so the list gives that room back too.
           */
          keyboardVerticalOffset={-insets.bottom}
          // The class name layer does not reach this component, so its size is a style.
          style={{ flex: 1 }}
        >
          {!offlineEmpty && !empty && (
            <GestureDetector gesture={closeKeyboard}>
              <Animated.FlatList
                ref={list}
                inverted
                onScroll={followScroll}
                scrollEventThrottle={16}
                data={newestFirst}
                keyExtractor={(row) => row.key}
                // On Android, a selection takes the focus. The thread must not scroll to the start of its message.
                scrollsChildToFocus={selectingIn === undefined}
                {...(rowsMove !== undefined && !lessMotion && { itemLayoutAnimation: rowsMove })}
                renderItem={({ item, index }) => (
                  <ThreadItem
                    row={item}
                    previous={newestFirst[index + 1]?.message}
                    sending={item.message !== undefined && sendingIds.has(item.message.id)}
                    receipt={
                      item.message !== undefined && item.message.id === newestSent?.messageId
                        ? receipt
                        : undefined
                    }
                    // The activity always shows a turn that runs now.
                    arrives={
                      loadedUpTo !== null && (item.message?.sequence ?? Infinity) > loadedUpTo
                    }
                    // A bot of an added server serves its files from there.
                    origin={client.originOf(bot.id) || origin}
                    client={client}
                    references={references}
                    selecting={item.key === selectingIn}
                    onSelectText={() => setSelectingIn(item.key)}
                    onReply={
                      canReply && item.message !== undefined
                        ? (bubble) =>
                            reply.start({ rowKey: item.key, message: item.message, bubble })
                        : undefined
                    }
                    {...(item.key === reply.repliedRowKey && { rowStyle: reply.rowStyle })}
                  />
                )}
                ListHeaderComponent={
                  // The messages scroll under the dock, so the newest one rests above it.
                  <Animated.View style={animatedDockStyle}>
                    <Animated.View style={animatedRoomStyle} />
                  </Animated.View>
                }
                // The oldest message scrolls clear of the header that lies over the list on iOS, and of the name pill under the bar.
                ListFooterComponent={<View style={{ height: headerHeight + TITLE_OVERHANG }} />}
                onEndReached={() => hasOlder && void client.loadOlderMessages(bot.id)}
                onEndReachedThreshold={0.5}
                keyboardDismissMode="interactive"
                contentContainerClassName="gap-1 px-5 py-3"
              />
            </GestureDetector>
          )}
        </KeyboardAvoidingView>
        {(offlineEmpty || empty) && (
          // The welcome text stands in the middle of its room, so the room itself shrinks for the keyboard.
          <KeyboardAvoidingView
            behavior="padding"
            keyboardVerticalOffset={-insets.bottom}
            style={StyleSheet.absoluteFill}
          >
            {offlineEmpty && (
              <OfflineThread
                bot={bot}
                serverName={botServer.name}
                topRoom={headerHeight + TITLE_OVERHANG}
                bottomRoom={listInset}
              />
            )}
            {!offlineEmpty && (
              <EmptyThread
                client={client}
                bot={bot}
                topRoom={headerHeight + TITLE_OVERHANG}
                bottomRoom={listInset}
              />
            )}
          </KeyboardAvoidingView>
        )}
      </BlurTarget>
      <ReplyHeader open={replying} onClose={closeReply} />
      {/* The messages scroll behind the header, which blurs them. */}
      <TopFade behindHeader blurTarget={messagesView} />
      {reply.replyTo !== undefined && (
        <ReplyScreen
          reply={reply}
          thread={messagesView}
          dockHeight={dockHeight}
          onEntered={() => field.current?.focus()}
          onClose={closeReply}
        >
          <ThreadItem
            row={{ key: reply.replyTo.rowKey, message: reply.replyTo.message }}
            previous={undefined}
            sending={false}
            arrives={false}
            origin={client.originOf(bot.id) || origin}
            client={client}
            references={references}
            selecting={false}
            onSelectText={() => {}}
            onReply={undefined}
            alone={{ timeStyle: reply.fadeStyle, bubbleStyle: reply.bubbleStyle }}
          />
        </ReplyScreen>
      )}
      {settling !== undefined && (
        <MessageSettle
          key={settling.id}
          message={settling}
          onSettled={() => setSettledMessage(settling.id)}
        />
      )}
      <NamePillPress bot={bot} />

      {/* The dock rides the keyboard. An open keyboard covers the safe area, so the dock gives that room back. */}
      <KeyboardStickyView
        offset={{ closed: 0, opened: insets.bottom }}
        style={{ position: "absolute", left: 0, right: 0, bottom: 0 }}
      >
        {/* The messages scroll under the dock. No text shows below the message field or behind the task line. */}
        <Animated.View
          pointerEvents="none"
          style={[
            // It reaches past the edge of the screen, because rounding can leave a strip of the messages there.
            {
              position: "absolute",
              right: 0,
              bottom: -DOCK_GAP,
              left: 0,
              height: dockCover + DOCK_GAP,
            },
            dockFadeStyle,
          ]}
        >
          <LinearGradient
            colors={[translucent(background, 0), background, background]}
            locations={[0, DOCK_FADE / Math.max(dockCover + DOCK_GAP, DOCK_FADE), 1]}
            style={{ flex: 1 }}
          />
        </Animated.View>
        <View
          onLayout={(event) => setDockHeight(event.nativeEvent.layout.height)}
          className="px-5"
          style={{ paddingBottom: insets.bottom + DOCK_GAP }}
        >
          {/* Force stop and the background tasks run in one line each over the message field, and the cards stand above them. The lines start on the icon column of the traces, as on desktop. */}
          <Animated.View
            onLayout={(event) => setTaskLineHeight(event.nativeEvent.layout.height)}
            className="absolute right-5 left-6 gap-2"
            // The lines and the card only turn clear during a reply. Without their room, the message would lose its place in the thread.
            pointerEvents={replying ? "none" : "auto"}
            style={[{ opacity: replying ? 0 : 1 }, overDockStyle]}
          >
            {!pickerOpen && <StopLine client={client} botId={bot.id} stop={thread.live.stop} />}
            {!pickerOpen && <TaskLine botId={bot.id} tasks={thread.live.tasks} />}
          </Animated.View>
          {/**
           * The card sits over the message field and out of its flow. The field then keeps its
           * place when a card comes or goes, and a card that leaves fades where it was.
           */}
          <Animated.View
            onLayout={(event) => setCardSlotHeight(event.nativeEvent.layout.height)}
            pointerEvents={replying ? "none" : "auto"}
            className="absolute right-5 left-5"
            // The card moves with the task line when the line comes or goes, so it never jumps.
            style={[
              {
                opacity: replying ? 0 : 1,
                transform: [{ translateY: -taskRoom }],
                transitionProperty: "transform",
                transitionDuration: TASK_LINE_MS,
                transitionTimingFunction: "ease-in-out",
              },
              overDockStyle,
            ]}
          >
            {/* The picker of the message field takes the place of a card while it is open. */}
            {!pickerOpen && <CardSlot client={client} bot={bot} live={thread.live} />}
          </Animated.View>
          {/* The way back to the newest message, as in the web client. It stands over a card, and the picker takes its place. */}
          <Animated.View
            pointerEvents={jumpShown ? "box-none" : "none"}
            className="absolute right-0 left-0 items-center"
            style={[
              {
                marginBottom: cardRoom,
                opacity: jumpShown ? 1 : 0,
                transform: [
                  { translateY: (jumpRests ? 0 : 8) - taskRoom },
                  { scale: jumpRests ? 1 : 0.95 },
                ],
                transitionProperty: ["opacity", "transform"],
                transitionDuration: 200,
                transitionTimingFunction: "ease-out",
              },
              overDockStyle,
            ]}
          >
            <GlassSurface className="size-9">
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Scroll to end"
                // The button is lower than a touch target, so the touch area reaches past it.
                hitSlop={4}
                onPress={() => list.current?.scrollToOffset({ offset: 0, animated: true })}
                className="size-full items-center justify-center active:opacity-60"
              >
                <ArrowDown size={18} color={foreground} />
              </Pressable>
            </GlassSurface>
          </Animated.View>
          <Composer
            bot={bot}
            skills={skills}
            bots={bots}
            projects={projects}
            replying={replying}
            field={field}
            onPickerOpenChange={setPickerOpen}
            onHeightChange={(height) => {
              "worklet";
              moveWithDock(height + insets.bottom + DOCK_GAP);
            }}
            working={thread.live.status === "working"}
            onSend={(text, files) => void send(text, files)}
            onStop={() => void client.interruptBot(bot.id)}
          />
        </View>
      </KeyboardStickyView>
    </View>
  );
}
