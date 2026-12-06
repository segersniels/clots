import { formatAge } from "@clots/client-runtime";
import type { PullRequestComment, PullRequestThread } from "@clots/contracts";
import { Image } from "expo-image";
import { ChevronRight } from "lucide-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { Markdown } from "@/components/markdown";
import { Text } from "@/components/ui/text";
import { useCssVariable } from "@/hooks/use-css-variable";
import { changePullRequest } from "@/utils/pull-requests";
import { translucent } from "@/utils/translucent";

import { usePullRequest } from "./use-pull-request";

/**
 * Shows a thread of comments under its line in the diff, as a card. Its footer has a field that
 * opens the reply bar, and Resolve. A resolved or outdated thread shows as one row until the
 * operator opens it.
 */
export function ThreadCard({
  thread,
  replying,
  onReply,
}: {
  thread: PullRequestThread;
  /** The reply bar writes in this thread, so its own field hides. */
  replying: boolean;
  onReply: () => void;
}) {
  const [open, setOpen] = useState(false);
  const divider = translucent(useCssVariable("--foreground"), 0.07);

  if ((thread.resolved || thread.outdated) && !open) {
    return <ClosedThreadRow thread={thread} onOpen={() => setOpen(true)} />;
  }

  return (
    <View className="overflow-hidden rounded-xl bg-muted">
      {thread.comments.map((comment, index) => (
        <View
          key={comment.id}
          style={index === 0 ? null : { borderTopWidth: 1, borderTopColor: divider }}
        >
          <CommentView comment={comment} />
        </View>
      ))}
      {!thread.resolved && <ThreadFooter thread={thread} replying={replying} onReply={onReply} />}
      {thread.resolved && <View className="h-2.5" />}
    </View>
  );
}

/** One comment: the avatar, the name and the age, and the text under them. A `note` says what a review did. */
export function CommentView({
  comment,
  note,
}: {
  comment: PullRequestComment;
  note?: string | undefined;
}) {
  return (
    <View className="gap-0.5 px-3 pt-2.5">
      <View className="flex-row items-center gap-1.5">
        {/* The circle keeps the place of an avatar that does not load. */}
        <View className="size-[18px] overflow-hidden rounded-full bg-input">
          <Image
            source={{ uri: comment.author.avatarUrl }}
            style={{ width: 18, height: 18 }}
            accessibilityIgnoresInvertColors
          />
        </View>
        <Text className="text-[13px] font-semibold text-foreground">{comment.author.login}</Text>
        <Text numberOfLines={1} className="shrink text-[13px] text-muted-foreground">
          {note === undefined ? "" : `${note} `}· {formatAge(comment.createdAt)}
        </Text>
      </View>
      <Markdown>{comment.body}</Markdown>
    </View>
  );
}

/** The field that opens the reply bar, and Resolve. */
function ThreadFooter({
  thread,
  replying,
  onReply,
}: {
  thread: PullRequestThread;
  replying: boolean;
  onReply: () => void;
}) {
  const { client, botId, pullRequestRef } = usePullRequest();
  const [resolving, setResolving] = useState(false);

  const resolve = async () => {
    setResolving(true);
    await changePullRequest(client, botId, pullRequestRef, () =>
      client.resolvePullRequestThread(botId, pullRequestRef, thread.id),
    ).catch(() => setResolving(false));
  };

  return (
    <View className="flex-row items-center gap-2 p-3 pt-2.5">
      {replying ? (
        <View className="h-8 flex-1" />
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Reply"
          onPress={onReply}
          className="h-8 flex-1 justify-center rounded-lg bg-background px-2.5 active:opacity-70"
        >
          <Text className="text-[13px] text-muted-foreground">Reply…</Text>
        </Pressable>
      )}
      <Pressable
        accessibilityRole="button"
        disabled={resolving}
        onPress={() => void resolve()}
        hitSlop={6}
        className={`h-8 justify-center px-2 active:opacity-70 ${resolving ? "opacity-50" : ""}`}
      >
        <Text className="text-[13px] font-medium text-foreground">Resolve</Text>
      </Pressable>
    </View>
  );
}

/** The one row of a resolved or outdated thread: how many comments it has, and who resolved it. */
function ClosedThreadRow({ thread, onOpen }: { thread: PullRequestThread; onOpen: () => void }) {
  const mutedForeground = useCssVariable("--muted-foreground");
  const fill = translucent(useCssVariable("--muted"), 0.5);
  const count = thread.comments.length;
  const label = thread.resolved ? "Resolved conversation" : "Outdated";
  const details = [`${count} ${count === 1 ? "comment" : "comments"}`, thread.resolvedBy].filter(
    (detail) => detail !== null,
  );

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint="Opens the conversation"
      onPress={onOpen}
      className="h-9 flex-row items-center gap-1.5 rounded-xl px-3 active:opacity-70"
      style={{ backgroundColor: fill }}
    >
      <ChevronRight size={14} color={mutedForeground} />
      <Text className="text-[13px] text-foreground">{label}</Text>
      <Text numberOfLines={1} className="shrink text-[13px] text-muted-foreground">
        · {details.join(" · ")}
      </Text>
    </Pressable>
  );
}
