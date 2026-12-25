import {
  describeDraft,
  formatRecent,
  hasContent,
  moodOf,
  needsOperator,
} from "@clots/client-runtime";
import type { BotSummary } from "@clots/contracts";
import { Link, useIsFocused } from "expo-router";
import { BellOff, MonitorOff, PencilLine } from "lucide-react-native";
import { useState, useSyncExternalStore, type ReactNode } from "react";
import { Pressable, View } from "react-native";
import Animated, { cubicBezier, useReducedMotion } from "react-native-reanimated";

import { Character } from "@/components/character";
import { Chevron } from "@/components/chevron";
import { Spinner } from "@/components/ui/spinner";
import { useCssVariable } from "@/hooks/use-css-variable";
import { useBotServer } from "@/hooks/use-bot-server";
import { useStore } from "@/hooks/use-store";
import { drafts } from "@/utils/drafts";
import { server } from "@/utils/server";
import { translucent } from "@/utils/translucent";

import { BotMenu, canMute } from "./bot-menu";
import { SwipeDismissLayer, SwipeRow, useSwipeCount } from "./swipe-row";
import { Text } from "@/components/ui/text";

/** Keeps the bot rows apart from each other and from the heading above them. */
export const BOT_ROWS = "gap-1 pt-1";

/** The status line of a working bot pulses, as in the web client. */
const PULSE_STYLE = {
  animationName: { "0%": { opacity: 1 }, "50%": { opacity: 0.5 }, "100%": { opacity: 1 } },
  animationDuration: "2s",
  animationTimingFunction: cubicBezier(0.4, 0, 0.6, 1),
  animationIterationCount: "infinite",
} as const;

/** How a mark at the end of the status line grows in when it shows. */
const MARK_EASING = cubicBezier(0.23, 1, 0.32, 1);

/** Shows the dot or the spinner at the end of the status line. Both lie over each other, and each one grows in when it shows. */
function Mark({ shown, children }: { shown: boolean; children: ReactNode }) {
  return (
    <Animated.View
      style={{
        position: "absolute",
        opacity: shown ? 1 : 0,
        transform: [{ scale: shown ? 1 : 0.5 }],
        transitionProperty: ["opacity", "transform"],
        transitionDuration: 200,
        transitionTimingFunction: MARK_EASING,
      }}
    >
      {children}
    </Animated.View>
  );
}

/** Shows one bot: its character, its name, when it last spoke and what it does now. */
export function BotRow({
  bot,
  projectName,
}: {
  bot: BotSummary;
  /** The project in front of the status line, in the inbox view, where projects mix. */
  projectName?: string | undefined;
}) {
  const client = useStore(server)?.client;
  const botServer = useBotServer(bot.id);
  const swipeCount = useSwipeCount();
  // A swipe does not end the press of the row, so the highlight holds only until a swipe starts.
  const [pressedInSwipe, setPressedInSwipe] = useState<number>();
  const pressed = pressedInSwipe === swipeCount;
  const [menuOpen, setMenuOpen] = useState(false);
  const accent = useCssVariable("--accent");
  const draftColor = useCssVariable("--draft");
  const mutedForeground = useCssVariable("--muted-foreground");
  const draft = useSyncExternalStore(drafts.subscribe, () => drafts.get().get(bot.id));
  // A bot that needs the operator keeps its status line.
  const draftShown = hasContent(draft) && bot.status !== "waiting";
  // An offline bot cannot answer or work, so the offline icon takes the place of the dot and the spinner.
  const offline = botServer.offline;
  const dotShown = needsOperator(bot) && !offline;
  // A bot that waits or is unread needs the operator more than a working bot, so the dot wins.
  const spinnerShown = bot.status === "working" && !dotShown && !offline;
  const unreadReply = bot.unread && moodOf(bot) === "waiting";
  const working = bot.status === "working";
  const reduceMotion = useReducedMotion();
  const screenFocused = useIsFocused();

  return (
    <SwipeRow bot={bot}>
      <BotMenu bot={bot} onOpenChange={setMenuOpen}>
        <Link href={{ pathname: "/bots/[botId]", params: { botId: bot.id } }} asChild>
          <Pressable
            // A screen reader cannot swipe, so the swipe actions are also actions of the row.
            accessibilityActions={[
              { name: "unread", label: bot.unread ? "Mark as read" : "Mark as unread" },
              { name: "pin", label: bot.pinned ? "Unpin" : "Pin" },
              ...(canMute(bot) ? [{ name: "mute", label: bot.muted ? "Unmute" : "Mute" }] : []),
            ]}
            onAccessibilityAction={(event) => {
              if (event.nativeEvent.actionName === "unread") {
                void client?.setBotUnread(bot.id, !bot.unread);
              }

              if (event.nativeEvent.actionName === "pin") {
                void client?.setBotPinned(bot.id, !bot.pinned);
              }

              if (event.nativeEvent.actionName === "mute") {
                void client?.setBotMuted(bot.id, !bot.muted);
              }
            }}
            onPressIn={() => setPressedInSwipe(swipeCount)}
            onPressOut={() => setPressedInSwipe(undefined)}
            className={`flex-row items-center gap-2.5 rounded-xl px-2.5 py-2 ${pressed ? "bg-accent" : ""}`}
            // The row of an open menu stays marked, lighter than a pressed row, as in the web client.
            style={menuOpen && !pressed ? { backgroundColor: translucent(accent, 0.6) } : undefined}
          >
            {/* The character dims itself and stays solid, so it still hides the connector to its clones. */}
            <Character shape={bot.shape} color={bot.color} mood={moodOf(bot)} dimmed={offline} />
            <View className={`min-w-0 flex-1 ${offline ? "opacity-50" : ""}`}>
              <View className="flex-row items-baseline gap-2">
                <View className="min-w-0 flex-1 flex-row items-center gap-1.5">
                  <Text
                    numberOfLines={1}
                    className={`shrink text-base text-foreground ${bot.unread ? "font-semibold" : "font-medium"}`}
                  >
                    {bot.name}
                  </Text>
                  {bot.muted && (
                    <View accessibilityLabel="Muted">
                      <BellOff size={12} color={mutedForeground} />
                    </View>
                  )}
                </View>
                {bot.lastMessageAt !== null && (
                  <Text className="text-xs text-muted-foreground">
                    {formatRecent(bot.lastMessageAt)}
                  </Text>
                )}
              </View>
              <View className="flex-row items-center gap-2">
                {draftShown ? (
                  <View className="min-w-0 flex-1 flex-row items-center gap-1.5">
                    <View className="flex-row items-center gap-0.5">
                      <PencilLine size={12} color={draftColor} />
                      <Text className="text-sm font-medium text-draft">Draft</Text>
                    </View>
                    <Text numberOfLines={1} className="shrink text-sm text-muted-foreground">
                      {describeDraft(draft)}
                    </Text>
                  </View>
                ) : (
                  <Animated.View
                    className="min-w-0 flex-1"
                    style={working && !reduceMotion && screenFocused ? PULSE_STYLE : undefined}
                  >
                    <Text
                      numberOfLines={1}
                      className={`text-sm ${working || unreadReply ? "text-foreground" : "text-muted-foreground"}`}
                    >
                      {projectName !== undefined && (
                        <Text className="text-sm text-muted-foreground">{projectName} · </Text>
                      )}
                      {bot.statusLine}
                    </Text>
                  </Animated.View>
                )}
                {/* The dot, the spinner and the offline icon share one place. The place opens and closes at once: a row in a list does not animate its layout. */}
                <View
                  className={`h-4 items-end justify-center overflow-hidden ${dotShown || spinnerShown || offline ? "w-4" : "w-0"}`}
                >
                  <Mark shown={dotShown}>
                    <View className="size-2 rounded-full bg-attention" />
                  </Mark>
                  <Mark shown={spinnerShown}>
                    <Spinner turning={spinnerShown} />
                  </Mark>
                  <Mark shown={offline}>
                    <MonitorOff size={14} color={mutedForeground} />
                  </Mark>
                </View>
              </View>
            </View>
          </Pressable>
        </Link>
      </BotMenu>
    </SwipeRow>
  );
}

/** Shows the clones of an orchestrating bot as one closed line, which opens into their rows. */
export function CloneGroup({
  clones,
  projectOf,
}: {
  clones: ReadonlyArray<BotSummary>;
  projectOf?: ((bot: BotSummary) => string) | undefined;
}) {
  const [expanded, setExpanded] = useState(false);
  // A closed group hides the dots and spinners of its clones, so the line shows one for them. The dot wins, as on a bot row.
  const dotShown = !expanded && clones.some(needsOperator);
  const spinnerShown = !expanded && !dotShown && clones.some((clone) => clone.status === "working");

  return (
    <View className="pt-1 pb-2">
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        onPress={() => setExpanded(!expanded)}
        hitSlop={12}
        className="flex-row items-center gap-1.5 pr-2.5 pl-14"
      >
        <Chevron open={expanded} />
        <Text className="text-sm text-muted-foreground">
          {clones.length === 1 ? "1 clone" : `${clones.length} clones`}
        </Text>
        {dotShown && <View className="ml-auto size-2 rounded-full bg-attention" />}
        {spinnerShown && (
          <View className="ml-auto">
            <Spinner />
          </View>
        )}
        <SwipeDismissLayer />
      </Pressable>
      {expanded && (
        <View className={`${BOT_ROWS} pl-4`}>
          {clones.map((clone) => (
            <BotRow key={clone.id} bot={clone} projectName={projectOf?.(clone)} />
          ))}
        </View>
      )}
    </View>
  );
}
