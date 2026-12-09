import type { Servers } from "@clots/client-runtime";
import type { BotId, PullRequestRef, PullRequestSummary } from "@clots/contracts";
import { useRouter } from "expo-router";
import { Check, ChevronDown, ChevronUp, FileText, GitPullRequest } from "lucide-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { Markdown } from "@/components/markdown";
import { Text } from "@/components/ui/text";
import { useCssVariable } from "@/hooks/use-css-variable";
import { useStore } from "@/hooks/use-store";
import { ChecksIcon, DiffStat, PersonAvatar } from "@/screens/pull-request/parts";
import { reviewAllowed } from "@/screens/pull-request/review";
import { pullRequestKey, pullRequestSummaryStore } from "@/utils/pull-requests";

/**
 * Shows a pull request that a bot reply links to, under that reply, as on desktop. A tap opens the
 * review sheet. The chevron opens the row in place, with the description, the files and the review
 * buttons.
 */
export function PullRequestRow({
  client,
  botId,
  pullRequestRef,
}: {
  client: Servers;
  botId: BotId;
  pullRequestRef: PullRequestRef;
}) {
  const state = useStore(pullRequestSummaryStore(client, botId, pullRequestRef));
  const pullRequest = state.status === "loaded" ? state.summary : null;
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const mutedForeground = useCssVariable("--muted-foreground");
  const key = pullRequestKey(pullRequestRef);

  const openSheet = (path?: string) =>
    router.push({
      pathname: path === undefined ? "/bots/[botId]/pr" : "/bots/[botId]/pr/file",
      params: { botId, key, ...(path !== undefined && { path }) },
    });

  const openReview = (event: "approve" | "request_changes") =>
    router.push({ pathname: "/bots/[botId]/pr-review", params: { botId, key, event } });

  const Toggle = open ? ChevronUp : ChevronDown;

  return (
    <View className="w-[85%] self-start overflow-hidden rounded-2xl bg-muted">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Open pull request ${pullRequestRef.number}`}
        onPress={() => openSheet()}
        className="flex-row items-center gap-2.5 py-2.5 pr-2 pl-3 active:opacity-70"
      >
        <GitPullRequest size={16} color={mutedForeground} />
        <View className="flex-1 gap-0.5">
          <Text numberOfLines={1} className="text-sm font-medium text-foreground">
            {pullRequest?.title ?? `${pullRequestRef.repo}#${pullRequestRef.number}`}
          </Text>
          <RowMeta pullRequestRef={pullRequestRef} pullRequest={pullRequest} />
        </View>
        {pullRequest !== null && <ChecksIcon pullRequest={pullRequest} />}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={open ? "Close the details" : "Show the details"}
          accessibilityState={{ expanded: open }}
          disabled={pullRequest === null}
          onPress={() => setOpen(!open)}
          hitSlop={8}
          className="size-7 items-center justify-center rounded-full active:bg-secondary"
        >
          <Toggle size={16} color={mutedForeground} />
        </Pressable>
      </Pressable>
      {open && pullRequest !== null && (
        <View className="gap-3 px-3 pb-3">
          {pullRequest.body.trim() !== "" && <Markdown>{pullRequest.body}</Markdown>}
          <View>
            {pullRequest.files.map((file) => (
              <Pressable
                key={file.path}
                accessibilityRole="button"
                onPress={() => openSheet(file.path)}
                className="h-8 flex-row items-center gap-2 active:opacity-70"
              >
                <FileText size={14} color={mutedForeground} />
                <Text numberOfLines={1} className="flex-1 text-[13px] text-foreground">
                  {file.path.split("/").at(-1)}
                </Text>
                <DiffStat additions={file.additions} deletions={file.deletions} />
              </Pressable>
            ))}
          </View>
          {reviewAllowed(pullRequest) && (
            <View className="flex-row justify-end gap-2">
              <Pressable
                accessibilityRole="button"
                onPress={() => openReview("request_changes")}
                className="h-8 justify-center rounded-lg bg-secondary px-3 active:opacity-70"
              >
                <Text className="text-[13px] font-medium text-foreground">Request changes</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => openReview("approve")}
                className="h-8 flex-row items-center gap-1.5 rounded-lg bg-primary px-3 active:opacity-70"
              >
                <ApproveIcon />
                <Text className="text-[13px] font-medium text-primary-foreground">Approve</Text>
              </Pressable>
            </View>
          )}
        </View>
      )}
    </View>
  );
}

/** The tick of the Approve button, in the color of its label. */
function ApproveIcon() {
  const primaryForeground = useCssVariable("--primary-foreground");

  return <Check size={14} color={primaryForeground} />;
}

/** The line under the title: the author, the repository and number, the count of files and the size of the change. */
function RowMeta({
  pullRequestRef,
  pullRequest,
}: {
  pullRequestRef: PullRequestRef;
  pullRequest: PullRequestSummary | null;
}) {
  const name = `${pullRequestRef.repo} #${pullRequestRef.number}`;

  // The row names the pull request while GitHub has not answered yet.
  if (pullRequest === null) {
    return <Text className="text-xs text-muted-foreground">{name}</Text>;
  }

  const fileCount = pullRequest.files.length;
  const { author } = pullRequest;

  return (
    <View className="flex-row items-center">
      {/* The author and the size of the change stay whole, so only the name and the files truncate. */}
      {author !== undefined && (
        <>
          <PersonAvatar person={author} size={16} style={{ marginRight: 4 }} />
          <Text className="shrink-0 text-xs text-muted-foreground">
            <Text className="text-xs text-foreground">{author.login}</Text> ·{" "}
          </Text>
        </>
      )}
      <Text numberOfLines={1} className="shrink text-xs text-muted-foreground">
        {name} · {fileCount} {fileCount === 1 ? "file" : "files"}
      </Text>
      <Text className="shrink-0 text-xs text-muted-foreground">
        {" · "}
        <DiffStat additions={pullRequest.additions} deletions={pullRequest.deletions} />
      </Text>
    </View>
  );
}
