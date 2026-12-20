import { formatAgo, LOGIN_RISK, type ClotsClient } from "@clots/client-runtime";
import type {
  ApprovalDecision,
  BotId,
  BotSummary,
  LoginRequest,
  PendingApproval,
  ThreadLiveState,
} from "@clots/contracts";
import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import type { ReactNode } from "react";
import { ScrollView, View } from "react-native";
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  FadeOut,
  useReducedMotion,
} from "react-native-reanimated";

import { Button } from "@/components/ui/button";

import { useDockStyle } from "@/hooks/use-dock-style";
import { Text } from "@/components/ui/text";

/** Gives the thread the time to make room, so the card does not show over the newest message. */
const ROOM_DELAY_MS = 100;

/** Brings a card up from the message field. */
const CARD_IN = FadeInDown.springify()
  .dampingRatio(1)
  .duration(350)
  .delay(ROOM_DELAY_MS)
  .withInitialValues({ transform: [{ translateY: 12 }] });

/** Takes a card away faster than it came, and with no slide. */
const CARD_OUT = FadeOut.duration(150).easing(Easing.bezier(0.23, 1, 0.32, 1));

/** Holds one thing that the bot asks, between the messages and the message field. */
function Card({ children }: { children: ReactNode }) {
  const dockStyle = useDockStyle();
  // With less motion, the card only fades in.
  const lessMotion = useReducedMotion();

  return (
    <Animated.View
      entering={lessMotion ? FadeIn.duration(200).delay(ROOM_DELAY_MS) : CARD_IN}
      exiting={CARD_OUT}
      // A card is the bot speaking, so it has the color of the bot's bubbles.
      className="rounded-[20px] bg-bubble-received p-3.5"
      style={dockStyle}
    >
      {children}
    </Animated.View>
  );
}

function Approval({
  client,
  botId,
  approval,
}: {
  client: ClotsClient;
  botId: BotId;
  approval: PendingApproval;
}) {
  const resolve = (decision: ApprovalDecision) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    void client.resolveApproval(botId, approval.id, decision);
  };

  return (
    <Card>
      <Text className="text-[15px] font-medium text-foreground">Allow {approval.toolName}?</Text>
      {/* The box holds three lines. A longer input scrolls inside it, so the card keeps its height. */}
      <ScrollView className="mt-2 max-h-[68px] rounded-[10px] bg-muted" nestedScrollEnabled>
        <Text selectable className="px-3 py-2.5 font-mono text-xs leading-4 text-muted-foreground">
          {approval.input}
        </Text>
      </ScrollView>
      <View className="mt-3 flex-row gap-2">
        <View className="flex-1">
          <Button onPress={() => resolve("allow")}>Allow once</Button>
        </View>
        {approval.canAllowAlways && (
          <Button variant="outline" onPress={() => resolve("allowAlways")}>
            Always allow
          </Button>
        )}
        <Button variant="outline" onPress={() => resolve("deny")}>
          Skip
        </Button>
      </View>
    </Card>
  );
}

/** Asks the operator to copy another bot's login into this bot's browser, and shows how the copy goes. */
function LoginRequestCard({
  client,
  bot,
  request,
}: {
  client: ClotsClient;
  bot: BotSummary;
  request: LoginRequest;
}) {
  const { from } = request;
  const resolve = (decision: "allow" | "skip") =>
    void client.resolveLoginRequest(bot.id, request.id, decision);

  if (request.state === "done") {
    return (
      <Card>
        <Text className="text-[15px] text-foreground">Copied. {bot.name} reloads the page.</Text>
      </Card>
    );
  }

  const copying = request.state === "copying";
  const allowLabel = { asking: "Allow", copying: "Copying…", failed: "Try again" }[request.state];

  return (
    <Card>
      <Text className="text-[15px] font-medium text-foreground">
        Use {from.name}'s login on {request.host}?
      </Text>
      <Text className="mt-2 text-[13px] text-muted-foreground">
        Copies this site's cookies and saved data. {bot.name} never sees them. {from.name} logged in{" "}
        {formatAgo(from.updatedAt)}. {LOGIN_RISK}
      </Text>
      {request.state === "failed" && (
        <Text className="mt-3 text-[13px] text-foreground">{request.error}</Text>
      )}
      <View className="mt-3 flex-row gap-2">
        <View className="flex-1">
          <Button disabled={copying} onPress={() => resolve("allow")}>
            {allowLabel}
          </Button>
        </View>
        <Button variant="outline" disabled={copying} onPress={() => resolve("skip")}>
          Skip
        </Button>
      </View>
    </Card>
  );
}

/**
 * Shows what the bot asks the operator, above the message field, so it stays in view while the
 * thread scrolls. One card shows at a time, and the next one comes when the operator answers.
 */
export function CardSlot({
  client,
  bot,
  live,
}: {
  client: ClotsClient;
  bot: BotSummary;
  live: ThreadLiveState;
}) {
  const router = useRouter();
  const approval = live.approvals[0];
  if (approval !== undefined) {
    return <Approval key={approval.id} client={client} botId={bot.id} approval={approval} />;
  }

  const { handoff } = live;
  if (handoff !== null) {
    return (
      <Card>
        <Text className="text-[15px] font-medium text-foreground">
          Take over {bot.name}'s screen
        </Text>
        <Text className="mt-1 text-sm text-muted-foreground">{handoff.reason}</Text>
        <View className="mt-3 flex-row gap-2">
          <View className="flex-1">
            <Button
              onPress={() =>
                router.push({ pathname: "/bots/[botId]/browser", params: { botId: bot.id } })
              }
            >
              Open screen
            </Button>
          </View>
          <Button variant="outline" onPress={() => void client.resolveHandoff(bot.id, handoff.id)}>
            I am done
          </Button>
        </View>
      </Card>
    );
  }

  if (live.loginRequest !== null) {
    return <LoginRequestCard client={client} bot={bot} request={live.loginRequest} />;
  }

  return null;
}
