import { useRouter } from "expo-router";
import { ChevronLeft, MessageCircle } from "lucide-react-native";
import { Pressable, ScrollView, View } from "react-native";
import { KeyboardStickyView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Sheet, SheetControl, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Text } from "@/components/ui/text";
import { useCssVariable } from "@/hooks/use-css-variable";
import { changePullRequest } from "@/utils/pull-requests";

import { ReplyBar } from "./reply-bar";
import { CommentView } from "./thread-card";
import { usePullRequest } from "./use-pull-request";

/** What a review did, after the name in its head. */
const REVIEW_NOTES = {
  approved: "approved",
  changes_requested: "requested changes",
  commented: "reviewed",
} as const;

/**
 * The page of the comments on the pull request itself and the bodies of its reviews, oldest first.
 * A review that left line comments links to their threads. The bar at the bottom adds a comment.
 */
export function PullRequestConversation() {
  const { client, botId, key, pullRequestRef, pullRequest } = usePullRequest();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const foreground = useCssVariable("--foreground");
  const mutedForeground = useCssVariable("--muted-foreground");

  const comment = async (body: string) => {
    await changePullRequest(client, botId, pullRequestRef, () =>
      client.commentOnPullRequest(botId, pullRequestRef, body),
    );
  };

  return (
    <Sheet form>
      <SheetHeader
        left={
          <SheetControl
            accessibilityLabel="Back"
            onPress={() => router.back()}
            className="h-11 flex-row items-center gap-0.5 pr-3.5 pl-2"
          >
            <ChevronLeft size={22} color={foreground} />
            <Text className="text-[15px] text-foreground">#{pullRequestRef.number}</Text>
          </SheetControl>
        }
      >
        <SheetTitle>Conversation</SheetTitle>
      </SheetHeader>
      <ScrollView
        contentContainerClassName="gap-2.5 px-4 pt-2 pb-6"
        keyboardShouldPersistTaps="handled"
      >
        {pullRequest?.conversation.length === 0 && (
          <Text className="py-6 text-center text-sm text-muted-foreground">No comments yet.</Text>
        )}
        {pullRequest?.conversation.map((item) => (
          <View key={item.id} className="overflow-hidden rounded-xl bg-muted pb-2.5">
            <CommentView
              comment={item}
              note={item.reviewState === undefined ? undefined : REVIEW_NOTES[item.reviewState]}
            />
            {item.lineComments?.map((lineComment) => (
              <Pressable
                key={lineComment.threadId}
                accessibilityRole="link"
                onPress={() =>
                  router.push({
                    pathname: "/bots/[botId]/pr/file",
                    params: { botId, key, path: lineComment.path, thread: lineComment.threadId },
                  })
                }
                className="flex-row items-center gap-1 px-3 pt-1.5 active:opacity-70"
              >
                <MessageCircle size={12} color={mutedForeground} />
                <Text numberOfLines={1} className="shrink text-xs text-muted-foreground">
                  Commented on{" "}
                  <Text className="text-xs text-muted-foreground underline">
                    {lineComment.path.split("/").at(-1)}
                  </Text>
                  {lineComment.line === null ? "" : ` line ${lineComment.line}`}
                </Text>
              </Pressable>
            ))}
          </View>
        ))}
      </ScrollView>
      <KeyboardStickyView offset={{ closed: 0, opened: insets.bottom }}>
        <ReplyBar
          autoFocus={false}
          placeholder="Comment on this pull request"
          sendLabel="Comment"
          onSend={comment}
        />
      </KeyboardStickyView>
    </Sheet>
  );
}
