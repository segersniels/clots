import { formatAge, isTestFile } from "@clots/client-runtime";
import type { PullRequest } from "@clots/contracts";
import { useRouter } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { Check, ChevronRight, FileText, GitBranch, MessageCircle, X } from "lucide-react-native";
import { Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Markdown } from "@/components/markdown";
import { Sheet, SheetControl, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Spinner } from "@/components/ui/spinner";
import { Text } from "@/components/ui/text";
import { useCssVariable } from "@/hooks/use-css-variable";
import { useMountEffect } from "@/hooks/use-mount-effect";
import { useStore } from "@/hooks/use-store";
import { refreshPullRequest, setTestsHidden, testsHidden } from "@/utils/pull-requests";

import { ChecksIcon, DiffStat, PersonAvatar } from "./parts";
import { reviewAllowed, type ReviewEvent } from "./review";
import { ReviewersRow } from "./reviewers";
import { usePullRequest } from "./use-pull-request";

/**
 * The first page of the review sheet: the title, the description, the conversation and the files of
 * a pull request. A file opens its diff on a page of its own. The review buttons stay at the
 * bottom.
 */
export function PullRequestHome() {
  const { client, botId, key, pullRequestRef, pullRequest, error } = usePullRequest();
  const router = useRouter();
  const foreground = useCssVariable("--foreground");

  // The cache keeps a copy for a minute, so ask GitHub again each time the sheet opens, to show new checks and threads.
  useMountEffect(() => {
    void refreshPullRequest(client, botId, pullRequestRef);
  });

  return (
    <Sheet form>
      <SheetHeader
        left={
          <SheetControl
            accessibilityLabel="Close"
            onPress={() => router.dismiss()}
            className="size-11 items-center justify-center"
          >
            <X size={20} color={foreground} />
          </SheetControl>
        }
      >
        <SheetTitle>{`#${pullRequestRef.number}`}</SheetTitle>
      </SheetHeader>
      {pullRequest === null ? (
        <LoadState error={error} />
      ) : (
        <>
          <Overview pullRequest={pullRequest} />
          <ReviewBar
            pullRequest={pullRequest}
            onReview={(event) =>
              router.push({ pathname: "/bots/[botId]/pr-review", params: { botId, key, event } })
            }
          />
        </>
      )}
    </Sheet>
  );
}

/** Shows that the pull request loads, or why GitHub did not send it. */
function LoadState({ error }: { error: string | null }) {
  return (
    <View className="flex-1 items-center justify-center gap-2 px-8">
      {error === null ? (
        <Spinner size={18} />
      ) : (
        <Text selectable className="text-center text-sm text-muted-foreground">
          {error}
        </Text>
      )}
    </View>
  );
}

/** The scrolling part of the first page. */
function Overview({ pullRequest }: { pullRequest: PullRequest }) {
  const { botId, key } = usePullRequest();
  const router = useRouter();
  const hideTests = useStore(testsHidden);
  const mutedForeground = useCssVariable("--muted-foreground");
  const shownFiles = hideTests
    ? pullRequest.files.filter((file) => !isTestFile(file.path))
    : pullRequest.files;
  const hiddenCount = pullRequest.files.length - shownFiles.length;
  const additions = shownFiles.reduce((sum, file) => sum + file.additions, 0);
  const deletions = shownFiles.reduce((sum, file) => sum + file.deletions, 0);

  return (
    <ScrollView contentContainerClassName="gap-4 px-4 pt-2 pb-6">
      <View className="gap-2">
        <Text selectable className="text-xl font-semibold text-foreground">
          {pullRequest.title}
        </Text>
        <View className="gap-1.5">
          <AuthorLine pullRequest={pullRequest} />
          <View className="flex-row flex-wrap items-center gap-x-3 gap-y-1">
            <ChecksIcon pullRequest={pullRequest} />
            <Pressable
              accessibilityRole="link"
              accessibilityHint="Opens the pull request on GitHub"
              onPress={() => void WebBrowser.openBrowserAsync(pullRequest.url)}
              hitSlop={6}
              className="active:opacity-70"
            >
              <Text className="text-[13px] text-foreground">
                {pullRequest.ref.repo} #{pullRequest.ref.number}
              </Text>
            </Pressable>
            <View className="flex-row items-center gap-1">
              <GitBranch size={12} color={mutedForeground} />
              <Text numberOfLines={1} className="text-[13px] text-muted-foreground">
                {pullRequest.branch}
              </Text>
            </View>
          </View>
        </View>
      </View>
      {pullRequest.body.trim() !== "" && <Markdown>{pullRequest.body}</Markdown>}
      <View>
        {/* An older server sends no reviewers, so the row stays away. */}
        {pullRequest.reviewers !== undefined && <ReviewersRow pullRequest={pullRequest} />}
        <ListRow
          icon={<MessageCircle size={16} color={mutedForeground} />}
          label="Conversation"
          end={
            <Text className="text-[13px] text-muted-foreground">
              {pullRequest.conversation.length}
            </Text>
          }
          onPress={() =>
            router.push({ pathname: "/bots/[botId]/pr/conversation", params: { botId, key } })
          }
        />
      </View>
      <View>
        <View className="h-8 flex-row items-center justify-between">
          <Text className="text-[13px] text-muted-foreground">
            Files · <DiffStat additions={additions} deletions={deletions} className="text-[13px]" />
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: hideTests }}
            onPress={() => setTestsHidden(!hideTests)}
            hitSlop={8}
            className={`h-6 justify-center rounded-md px-2 active:opacity-70 ${hideTests ? "bg-secondary" : ""}`}
          >
            <Text
              className={`text-xs font-medium ${hideTests ? "text-foreground" : "text-muted-foreground"}`}
            >
              {hideTests ? "Show tests" : "Hide tests"}
            </Text>
          </Pressable>
        </View>
        {shownFiles.map((file) => (
          <ListRow
            key={file.path}
            icon={<FileText size={16} color={mutedForeground} />}
            label={file.path.split("/").at(-1) ?? file.path}
            end={
              <DiffStat
                additions={file.additions}
                deletions={file.deletions}
                className="text-[13px]"
              />
            }
            onPress={() =>
              router.push({
                pathname: "/bots/[botId]/pr/file",
                params: { botId, key, path: file.path },
              })
            }
          />
        ))}
        {hiddenCount > 0 && (
          <Text className="pt-1 text-xs text-muted-foreground">
            {hiddenCount} test {hiddenCount === 1 ? "file" : "files"} hidden
          </Text>
        )}
      </View>
    </ScrollView>
  );
}

/** Names who opened the pull request and when. An older server sends no author, so the line stays away. */
function AuthorLine({ pullRequest }: { pullRequest: PullRequest }) {
  const { author, createdAt } = pullRequest;
  if (author === undefined) {
    return null;
  }

  const age = createdAt === undefined ? null : formatAge(createdAt);
  // Under a minute, the age reads "now", as on the web.
  const opened = age === "now" ? " · opened now" : ` · opened ${age} ago`;

  return (
    <View className="flex-row items-center gap-1.5">
      <PersonAvatar person={author} size={16} />
      <Text numberOfLines={1} className="shrink text-[13px] text-muted-foreground">
        <Text className="text-[13px] font-medium text-foreground">{author.login}</Text>
        {age === null ? "" : opened}
      </Text>
    </View>
  );
}

/** A row that opens a page of the sheet: an icon, a label, a value at the end and a chevron. */
function ListRow({
  icon,
  label,
  end,
  onPress,
}: {
  icon: React.ReactNode;
  label: string;
  end: React.ReactNode;
  onPress: () => void;
}) {
  const mutedForeground = useCssVariable("--muted-foreground");

  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      className="h-11 flex-row items-center gap-2.5 active:opacity-70"
    >
      {icon}
      <Text numberOfLines={1} className="flex-1 text-[15px] text-foreground">
        {label}
      </Text>
      {end}
      <ChevronRight size={16} color={mutedForeground} />
    </Pressable>
  );
}

/**
 * The review buttons at the bottom of the first page. After a review, the button of that kind gives
 * its place to what the operator sent. A pull request that the operator cannot review has no bar.
 */
function ReviewBar({
  pullRequest,
  onReview,
}: {
  pullRequest: PullRequest;
  onReview: (event: ReviewEvent) => void;
}) {
  const insets = useSafeAreaInsets();
  const primaryForeground = useCssVariable("--primary-foreground");
  const success = useCssVariable("--success");

  if (!reviewAllowed(pullRequest)) {
    return null;
  }

  return (
    <View
      className="flex-row gap-2 px-4 pt-2"
      style={{ paddingBottom: Math.max(insets.bottom, 12) }}
    >
      {pullRequest.viewerReview === "changes_requested" ? (
        <View className="h-11 flex-1 items-center justify-center">
          <Text className="text-[15px] font-medium text-destructive">You requested changes</Text>
        </View>
      ) : (
        <Pressable
          accessibilityRole="button"
          onPress={() => onReview("request_changes")}
          className="h-11 flex-1 items-center justify-center rounded-xl bg-secondary active:opacity-70"
        >
          <Text className="text-[15px] font-medium text-foreground">Request changes</Text>
        </Pressable>
      )}
      {pullRequest.viewerReview === "approved" ? (
        <View className="h-11 flex-1 flex-row items-center justify-center gap-1.5">
          <Check size={16} color={success} />
          <Text className="text-[15px] font-medium text-success">You approved</Text>
        </View>
      ) : (
        <Pressable
          accessibilityRole="button"
          onPress={() => onReview("approve")}
          className="h-11 flex-1 flex-row items-center justify-center gap-1.5 rounded-xl bg-primary active:opacity-70"
        >
          <Check size={16} color={primaryForeground} />
          <Text className="text-[15px] font-medium text-primary-foreground">Approve</Text>
        </Pressable>
      )}
    </View>
  );
}
