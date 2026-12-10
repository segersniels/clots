import type { PullRequestSummary } from "@clots/contracts";
import * as Haptics from "expo-haptics";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Check } from "lucide-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { SheetTextArea } from "@/components/ui/sheet";
import { Text } from "@/components/ui/text";
import { useCssVariable } from "@/hooks/use-css-variable";
import { changePullRequest } from "@/utils/pull-requests";

import { usePullRequest } from "./use-pull-request";

/** The kinds of review that the phone sends. */
export type ReviewEvent = "approve" | "request_changes";

/** The words of each kind of review. */
const REVIEW_TEXTS = {
  approve: {
    title: "Approve this pull request",
    placeholder: "Add a comment (optional)",
    send: "Approve",
  },
  request_changes: {
    title: "Request changes",
    placeholder: "What needs to change?",
    send: "Request changes",
  },
} as const;

/**
 * Tells whether the operator can review the pull request. GitHub does not take a review of one's
 * own pull request, and a merged or closed one has nothing left to review.
 */
export const reviewAllowed = (pullRequest: PullRequestSummary) =>
  pullRequest.state === "open" && !pullRequest.viewerIsAuthor;

/**
 * Sends an approval or a request for changes, with a message, in a small sheet over the review
 * sheet. A request for changes needs a message. When GitHub refuses the review, the sheet stays
 * open with the text and shows GitHub's reason.
 */
export function ReviewSheet() {
  const { client, botId, pullRequestRef } = usePullRequest();
  const { event } = useLocalSearchParams<{ event: ReviewEvent }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const primaryForeground = useCssVariable("--primary-foreground");
  const texts = REVIEW_TEXTS[event];
  const ready = !sending && (event === "approve" || body.trim() !== "");

  const send = async () => {
    setSending(true);
    setError(null);

    try {
      await changePullRequest(client, botId, pullRequestRef, () =>
        client.reviewPullRequest(botId, pullRequestRef, event, body.trim()),
      );
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      router.back();
    } catch (cause) {
      setError((cause as Error).message);
      setSending(false);
    }
  };

  return (
    <View className="gap-4 px-4 pt-6" style={{ paddingBottom: insets.bottom + 16 }}>
      <Text className="text-center text-[17px] font-semibold text-foreground">{texts.title}</Text>
      <View className="gap-1.5">
        <SheetTextArea
          autoFocus
          value={body}
          onChangeText={setBody}
          placeholder={texts.placeholder}
          accessibilityLabel={texts.placeholder}
          minHeight={110}
        />
        {error !== null && <Text className="px-1 text-xs text-destructive">{error}</Text>}
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: !ready }}
        disabled={!ready}
        onPress={() => void send()}
        className={`h-12 flex-row items-center justify-center gap-2 rounded-xl bg-primary active:opacity-80 ${ready ? "" : "opacity-50"}`}
      >
        {event === "approve" && <Check size={16} color={primaryForeground} />}
        <Text className="text-[15px] font-medium text-primary-foreground">{texts.send}</Text>
      </Pressable>
    </View>
  );
}
