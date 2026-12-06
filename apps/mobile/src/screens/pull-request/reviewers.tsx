import type { GitHubPerson, PullRequest, PullRequestReviewer } from "@clots/contracts";
import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import { Search, UserPlus, Users } from "lucide-react-native";
import { useState } from "react";
import { Pressable, ScrollView, TextInput, View } from "react-native";
import Animated, { FadeIn, FadeOut } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Spinner } from "@/components/ui/spinner";
import { Text } from "@/components/ui/text";
import { useCssVariable } from "@/hooks/use-css-variable";
import { useMountEffect } from "@/hooks/use-mount-effect";
import { changePullRequest } from "@/utils/pull-requests";
import { mixColors } from "@/utils/translucent";

import { PersonAvatar } from "./parts";
import { usePullRequest } from "./use-pull-request";

/** The rows of the request sheet that show before the list scrolls. */
const VISIBLE_PEOPLE = 6;

/** Says what a reviewer did, or that the pull request waits for them. */
const reviewerText = ({ person, state, stale }: PullRequestReviewer) => {
  if (state === "approved") {
    return stale ? `${person.login} approved an earlier commit` : `${person.login} approved`;
  }

  if (state === "changes_requested") {
    return stale
      ? `${person.login} requested changes on an earlier commit`
      : `${person.login} requested changes`;
  }

  return `Waiting for ${person.login}`;
};

/**
 * The row of the reviewers on the first page of the review sheet: their avatars, with a ring for
 * each verdict, and a button that asks one more person. A phone has no hover, so a tap on an avatar
 * shows what that person did in a tooltip above the row, and a second tap hides it.
 */
export function ReviewersRow({ pullRequest }: { pullRequest: PullRequest }) {
  const { botId, key } = usePullRequest();
  const router = useRouter();
  const [shownLogin, setShownLogin] = useState<string | null>(null);
  const mutedForeground = useCssVariable("--muted-foreground");
  const foreground = useCssVariable("--foreground");
  const reviewers = pullRequest.reviewers ?? [];
  const shownReviewer = reviewers.find((reviewer) => reviewer.person.login === shownLogin);

  return (
    <View className="h-11 flex-row items-center gap-2.5">
      {shownReviewer !== undefined && (
        <Animated.View
          entering={FadeIn.duration(150)}
          exiting={FadeOut.duration(150)}
          pointerEvents="none"
          className="absolute inset-x-0 bottom-full items-end"
        >
          <View className="rounded-lg bg-foreground px-2.5 py-1.5">
            <Text className="text-[13px] text-background">{reviewerText(shownReviewer)}</Text>
          </View>
        </Animated.View>
      )}
      <Users size={16} color={mutedForeground} />
      <Text numberOfLines={1} className="flex-1 text-[15px] text-foreground">
        Reviewers
      </Text>
      <View className="flex-row items-center">
        {reviewers.map((reviewer, index) => (
          <Pressable
            key={reviewer.person.login}
            accessibilityRole="button"
            accessibilityLabel={reviewerText(reviewer)}
            onPress={() =>
              setShownLogin(shownLogin === reviewer.person.login ? null : reviewer.person.login)
            }
            hitSlop={{ top: 13, bottom: 13 }}
            style={index === 0 ? null : { marginLeft: -4 }}
          >
            <ReviewerAvatar reviewer={reviewer} />
          </Pressable>
        ))}
      </View>
      {pullRequest.state === "open" && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Request a reviewer"
          onPress={() =>
            router.push({ pathname: "/bots/[botId]/pr-reviewer", params: { botId, key } })
          }
          hitSlop={6}
          className="size-8 items-center justify-center rounded-full bg-secondary active:opacity-70"
        >
          <UserPlus size={16} color={foreground} />
        </Pressable>
      )}
    </View>
  );
}

/**
 * One avatar of the stack. Its ring is a shadow, so the avatar keeps its size. A reviewer without a
 * verdict gets a ring in the sheet color, which cuts the avatar out of the one before. A verdict on
 * an earlier commit shows in a faded color.
 */
function ReviewerAvatar({ reviewer }: { reviewer: PullRequestReviewer }) {
  const popover = useCssVariable("--popover");
  const success = useCssVariable("--success");
  const destructive = useCssVariable("--destructive");
  const stateColors = { approved: success, changes_requested: destructive };
  const stateColor = reviewer.state === null ? popover : stateColors[reviewer.state];
  const ringColor = reviewer.stale ? mixColors(stateColor, popover, 0.45) : stateColor;

  return (
    <PersonAvatar
      person={reviewer.person}
      size={18}
      style={{ boxShadow: `0 0 0 1.5px ${ringColor}` }}
    />
  );
}

/**
 * The small sheet that asks one more person to review: a search field and the people with access,
 * without the author and the people already asked. A tap asks the person at once and closes the
 * sheet. When GitHub refuses, the sheet stays open and shows GitHub's reason.
 */
export function RequestReviewerSheet() {
  const { client, botId, pullRequestRef, pullRequest } = usePullRequest();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [people, setPeople] = useState<ReadonlyArray<GitHubPerson> | null>(null);
  const [query, setQuery] = useState("");
  const [requesting, setRequesting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mutedForeground = useCssVariable("--muted-foreground");

  useMountEffect(() => {
    client.listPullRequestReviewerCandidates(botId, pullRequestRef).then(
      (found) => setPeople(found),
      (cause: { message?: string }) => {
        setPeople([]);
        setError(cause.message ?? "GitHub did not answer.");
      },
    );
  });

  const asked = new Set(pullRequest?.reviewers?.map((reviewer) => reviewer.person.login));
  const needle = query.trim().toLowerCase();
  const shownPeople = (people ?? []).filter(
    (person) => !asked.has(person.login) && person.login.toLowerCase().includes(needle),
  );

  const request = async (login: string) => {
    setRequesting(true);
    setError(null);

    try {
      await changePullRequest(client, botId, pullRequestRef, () =>
        client.requestPullRequestReviewer(botId, pullRequestRef, login),
      );
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      router.back();
    } catch (cause) {
      setError((cause as Error).message);
      setRequesting(false);
    }
  };

  return (
    <View className="gap-3 px-4 pt-6" style={{ paddingBottom: insets.bottom + 16 }}>
      <Text className="text-center text-[17px] font-semibold text-foreground">
        Request a reviewer
      </Text>
      <View className="h-10 flex-row items-center gap-2 rounded-[10px] bg-secondary px-3">
        <Search size={16} color={mutedForeground} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          accessibilityLabel="Search people with access"
          placeholder="Search people with access"
          placeholderTextColor={mutedForeground}
          autoCapitalize="none"
          autoCorrect={false}
          // A size class with its own value sets no line height. iOS draws the text of a one-line field with a line height low in the field.
          className="flex-1 text-[16px] text-foreground"
          // Android ignores the padding classes on a text field, so the padding is a style.
          style={{ paddingHorizontal: 0, paddingVertical: 8 }}
        />
      </View>
      <ScrollView style={{ maxHeight: VISIBLE_PEOPLE * 44 }} keyboardShouldPersistTaps="handled">
        {people === null && (
          <View className="h-11 items-center justify-center">
            <Spinner size={18} />
          </View>
        )}
        {people !== null && error === null && shownPeople.length === 0 && (
          <Text className="py-3 text-center text-sm text-muted-foreground">
            {needle === "" ? "Nobody else has access." : "Nobody matches."}
          </Text>
        )}
        {shownPeople.map((person) => (
          <Pressable
            key={person.login}
            accessibilityRole="button"
            accessibilityState={{ disabled: requesting }}
            disabled={requesting}
            onPress={() => void request(person.login)}
            className="h-11 flex-row items-center gap-3 active:opacity-70"
          >
            <PersonAvatar person={person} size={24} />
            <Text numberOfLines={1} className="flex-1 text-[16px] text-foreground">
              {person.login}
            </Text>
          </Pressable>
        ))}
      </ScrollView>
      {error !== null && <Text className="px-1 text-xs text-destructive">{error}</Text>}
    </View>
  );
}
