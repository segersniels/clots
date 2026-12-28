import { CREDENTIAL_LABELS, formatAgo, LOGIN_RISK, type ClotsClient } from "@clots/client-runtime";
import type {
  ApprovalDecision,
  BotId,
  BotSummary,
  CredentialField,
  CredentialRequest,
  LoginRequest,
  PendingApproval,
  ThreadLiveState,
} from "@clots/contracts";
import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import { useRef, useState, type ComponentRef, type ReactNode } from "react";
import { Keyboard, Pressable, ScrollView, View } from "react-native";
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  FadeOut,
  useReducedMotion,
} from "react-native-reanimated";

import { Button } from "@/components/ui/button";

import { useCssVariable } from "@/hooks/use-css-variable";
import { useDockStyle } from "@/hooks/use-dock-style";
import { Text, TextInput } from "@/components/ui/text";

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

/** The keyboard and the autofill of each field of the password card. */
const CREDENTIAL_INPUTS = {
  username: { autoComplete: "username", keyboardType: "email-address" },
  password: { autoComplete: "current-password", secureTextEntry: true },

  // Some codes have letters, which a number pad cannot type.
  code: { autoComplete: "one-time-code", keyboardType: "numbers-and-punctuation" },
} as const;

/**
 * Asks the operator to type a login that the server fills into the bot's browser. What the operator
 * types stays in refs until the submit, so no state or store of the app ever holds it.
 */
function CredentialCard({
  client,
  bot,
  request,
  onOpenScreen,
}: {
  client: ClotsClient;
  bot: BotSummary;
  request: CredentialRequest;
  onOpenScreen: () => void;
}) {
  const [screenOpened, setScreenOpened] = useState(false);
  const mutedForeground = useCssVariable("--muted-foreground");
  const typed = useRef<{ [Name in CredentialField]?: string }>({});
  const inputs = useRef<{ [Name in CredentialField]?: ComponentRef<typeof TextInput> | null }>({});

  const fillIn = () => {
    const values = typed.current;
    const missing = request.fields.find((field) => !values[field]);
    if (missing !== undefined) {
      inputs.current[missing]?.focus();

      return;
    }

    typed.current = {};
    for (const field of request.fields) {
      inputs.current[field]?.clear();
    }

    Keyboard.dismiss();
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    void client.resolveCredentialRequest(bot.id, request.id, values);
  };

  if (request.state === "done") {
    return (
      <Card>
        <Text className="text-[15px] text-foreground">Filled in on {request.host}.</Text>
      </Card>
    );
  }

  if (request.state === "failed") {
    return (
      <Card>
        <Text className="text-[15px] text-destructive">{request.error}</Text>
      </Card>
    );
  }

  const filling = request.state === "filling";

  return (
    <Card>
      <Text className="text-[15px] font-medium text-foreground">Log in on {request.host}</Text>
      {request.pageHost !== undefined && (
        <Text className="mt-1 text-[13px] text-muted-foreground">
          The form is part of a page on {request.pageHost}.
        </Text>
      )}
      <View className="mt-3 gap-2">
        {request.fields.map((field, index) => {
          const last = index === request.fields.length - 1;

          return (
            <TextInput
              key={field}
              ref={(input) => {
                inputs.current[field] = input;
              }}
              onChangeText={(text) => {
                typed.current[field] = text;
              }}
              // The keyboard stays open between the fields.
              submitBehavior="submit"
              onSubmitEditing={() =>
                last ? fillIn() : inputs.current[request.fields[index + 1]!]?.focus()
              }
              returnKeyType={last ? "go" : "next"}
              editable={!filling}
              accessibilityLabel={CREDENTIAL_LABELS[field]}
              // A label over each field would push the card under the header on a small phone with the keyboard open.
              placeholder={CREDENTIAL_LABELS[field]}
              placeholderTextColor={mutedForeground}
              autoCapitalize="none"
              autoCorrect={false}
              spellCheck={false}
              {...CREDENTIAL_INPUTS[field]}
              className={`h-11 rounded-xl bg-background text-[15px] text-foreground ${filling ? "opacity-50" : ""}`}
              // Android ignores the padding classes on a text field, so the padding is a style.
              style={{ paddingHorizontal: 14, paddingVertical: 0 }}
            />
          );
        })}
      </View>
      <Text className="mt-2 text-[13px] text-muted-foreground">
        clots fills it into {bot.name}'s browser. It does not show it to {bot.name} and does not
        save it.
      </Text>
      <View className="mt-3 flex-row gap-2">
        <View className="flex-1">
          <Button disabled={filling} onPress={fillIn}>
            {filling ? "Filling…" : "Log in"}
          </Button>
        </View>
        <Button
          variant="outline"
          disabled={filling}
          onPress={() => {
            setScreenOpened(true);
            Keyboard.dismiss();
            onOpenScreen();
          }}
        >
          Open screen
        </Button>
        <Button
          variant="outline"
          disabled={filling}
          onPress={() => void client.resolveCredentialRequest(bot.id, request.id, null)}
        >
          Decline
        </Button>
      </View>
      {screenOpened && (
        <Animated.View entering={FadeIn.duration(200)} className="mt-3 flex-row flex-wrap gap-x-1">
          <Text className="text-[13px] text-muted-foreground">
            Logged in on the screen yourself?
          </Text>
          <Pressable
            accessibilityRole="button"
            disabled={filling}
            // The request brings a takeover with the same id, which this ends.
            onPress={() => void client.resolveHandoff(bot.id, request.id)}
            hitSlop={13}
            className={filling ? "opacity-50" : "active:opacity-70"}
          >
            <Text className="text-[13px] font-medium text-foreground">I am done</Text>
          </Pressable>
        </Animated.View>
      )}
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
  const openScreen = () =>
    router.push({ pathname: "/bots/[botId]/browser", params: { botId: bot.id } });
  const approval = live.approvals[0];
  if (approval !== undefined) {
    return <Approval key={approval.id} client={client} botId={bot.id} approval={approval} />;
  }

  const { credentialRequest, handoff } = live;

  // The password card brings a takeover along for older clients, so it comes before the takeover.
  if (credentialRequest) {
    return (
      <CredentialCard
        key={credentialRequest.id}
        client={client}
        bot={bot}
        request={credentialRequest}
        onOpenScreen={openScreen}
      />
    );
  }

  if (handoff !== null) {
    return (
      <Card>
        <Text className="text-[15px] font-medium text-foreground">
          Take over {bot.name}'s screen
        </Text>
        <Text className="mt-1 text-sm text-muted-foreground">{handoff.reason}</Text>
        <View className="mt-3 flex-row gap-2">
          <View className="flex-1">
            <Button onPress={openScreen}>Open screen</Button>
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
