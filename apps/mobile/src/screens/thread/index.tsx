import { unconfirmedMessages } from "@clots/client-runtime";
import type { BotSummary, Message as ThreadMessage } from "@clots/contracts";
import * as Crypto from "expo-crypto";
import { useEffect, useState } from "react";
import { useHeaderHeight } from "expo-router/react-navigation";
import { FlatList, View } from "react-native";
import { KeyboardAvoidingView, KeyboardStickyView } from "react-native-keyboard-controller";
import Animated, {
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useStore } from "@/hooks/use-store";
import type { Server } from "@/utils/server";

import { CardSlot } from "./card-slot";
import { Composer } from "./composer";
import { Live } from "./live";
import { ThreadItem } from "./thread-item";

/** A message that the operator sent from this phone, until the server's copy takes its place. */
interface SentMessage {
  readonly id: string;
  readonly text: string;
  readonly createdAt: number;
}

/** The space between the dock and the keyboard or the edge of the screen, and between the dock and the newest message. */
const DOCK_GAP = 8;

/** Shows the conversation with one bot: its messages, what it does now, and the field to answer it. */
export function Thread({ server: { origin, client }, bot }: { server: Server; bot: BotSummary }) {
  const thread = useStore(client.thread(bot.id));
  const [sent, setSent] = useState<ReadonlyArray<SentMessage>>([]);
  const [dockHeight, setDockHeight] = useState(0);
  const [cardSlotHeight, setCardSlotHeight] = useState(0);
  // A card takes its height and the gap to the message field. Without a card, there is no gap to add.
  const cardRoom = cardSlotHeight > 0 ? cardSlotHeight + DOCK_GAP : 0;
  const listInset = dockHeight + cardRoom + DOCK_GAP;
  const animatedInset = useSharedValue(0);
  const listInsetStyle = useAnimatedStyle(() => ({ paddingBottom: animatedInset.get() }));

  /**
   * More room comes at once, so a card never shows over a message. Less room comes with the spring
   * of the message field, so the thread does not jump when a card leaves.
   */
  useEffect(() => {
    if (listInset > animatedInset.get()) {
      animatedInset.set(listInset);

      return;
    }

    animatedInset.set(
      withSpring(listInset, {
        duration: 300,
        dampingRatio: 1,
        reduceMotion: ReduceMotion.System,
      }),
    );
  }, [animatedInset, listInset]);
  const insets = useSafeAreaInsets();
  const headerHeight = useHeaderHeight();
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
  // The list is inverted, so its first item is the newest message, at the bottom.
  const newestFirst = messages.toReversed();
  // The thread holds only the pages that it loaded. The first message of a thread has sequence 1.
  const hasOlder = thread.synced && (thread.messages[0]?.sequence ?? 1) > 1;

  // The open conversation is read, so the bot does not turn unread while the operator looks at it.
  useEffect(() => client.viewBot(bot.id), [client, bot.id]);

  const { unread } = bot;
  useEffect(() => {
    if (unread) {
      void client.setBotUnread(bot.id, false);
    }
  }, [client, bot.id, unread]);

  const send = async (text: string) => {
    const message = { id: Crypto.randomUUID(), text, createdAt: Date.now() };
    setSent((current) => [...current, message]);

    try {
      await client.sendMessage(bot.id, message.id, text);
    } catch {
      // A failed send takes the message out of the thread again.
      setSent((current) => current.filter((other) => other.id !== message.id));
    }
  };

  return (
    <View className="flex-1 bg-background">
      <KeyboardAvoidingView
        behavior="padding"
        keyboardVerticalOffset={headerHeight}
        // The class name layer does not reach this component, so its size is a style.
        style={{ flex: 1 }}
      >
        <FlatList
          inverted
          data={newestFirst}
          keyExtractor={(message) => message.id}
          renderItem={({ item, index }) => (
            <ThreadItem
              message={item}
              previous={newestFirst[index + 1]}
              sending={sendingIds.has(item.id)}
              origin={origin}
            />
          )}
          ListHeaderComponent={
            // The messages scroll under the dock, so the newest one rests above it.
            <Animated.View style={listInsetStyle}>
              <Live live={thread.live} />
            </Animated.View>
          }
          onEndReached={() => hasOlder && void client.loadOlderMessages(bot.id)}
          onEndReachedThreshold={0.5}
          keyboardDismissMode="interactive"
          contentContainerClassName="gap-1.5 px-3 py-3"
        />
      </KeyboardAvoidingView>

      {/* The dock rides the keyboard. An open keyboard covers the safe area, so the dock gives that room back. */}
      <KeyboardStickyView
        offset={{ closed: 0, opened: insets.bottom }}
        style={{ position: "absolute", left: 0, right: 0, bottom: 0 }}
      >
        <View
          onLayout={(event) => setDockHeight(event.nativeEvent.layout.height)}
          className="px-3"
          style={{ paddingBottom: insets.bottom + DOCK_GAP }}
        >
          {/**
           * The card sits over the message field and out of its flow. The field then keeps its
           * place when a card comes or goes, and a card that leaves fades where it was.
           */}
          <View
            onLayout={(event) => setCardSlotHeight(event.nativeEvent.layout.height)}
            className="absolute right-3 left-3"
            style={{ bottom: dockHeight + DOCK_GAP }}
          >
            <CardSlot client={client} bot={bot} live={thread.live} />
          </View>
          <Composer
            botName={bot.name}
            working={thread.live.status === "working"}
            onSend={(text) => void send(text)}
            onStop={() => void client.interruptBot(bot.id)}
          />
        </View>
      </KeyboardStickyView>
    </View>
  );
}
