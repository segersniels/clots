import type { PullRequest } from "@clots/contracts";
import { CircleCheck, CircleX } from "lucide-react-native";
import { View } from "react-native";

import { Spinner } from "@/components/ui/spinner";
import { Text } from "@/components/ui/text";
import { useCssVariable } from "@/hooks/use-css-variable";

/** The label of each state of the checks, which a screen reader reads in place of the icon. */
const CHECKS_LABELS = {
  passed: "Checks passed",
  failed: "Checks failed",
  running: "Checks running",
} as const;

/**
 * Shows the checks of a pull request as one icon, as on desktop: a green tick, a red cross or a
 * spinner. A merged pull request shows a "Merged" pill instead, because its checks no longer matter.
 */
export function ChecksIcon({ pullRequest }: { pullRequest: PullRequest }) {
  const success = useCssVariable("--success");
  const destructive = useCssVariable("--destructive");
  const mutedForeground = useCssVariable("--muted-foreground");

  if (pullRequest.state === "merged") {
    return (
      <View className="h-5 justify-center rounded-full bg-secondary px-2">
        <Text className="text-[11px] font-medium text-muted-foreground">Merged</Text>
      </View>
    );
  }

  // A pull request without checks shows nothing.
  if (pullRequest.checks === null) {
    return null;
  }

  return (
    <View accessible accessibilityLabel={CHECKS_LABELS[pullRequest.checks]}>
      {pullRequest.checks === "passed" && <CircleCheck size={16} color={success} />}
      {pullRequest.checks === "failed" && <CircleX size={16} color={destructive} />}
      {pullRequest.checks === "running" && <Spinner size={16} color={mutedForeground} />}
    </View>
  );
}

/** Shows the lines that a change adds and removes, in the colors of the diff. */
export function DiffStat({
  additions,
  deletions,
  className = "text-xs",
}: {
  additions: number;
  deletions: number;
  /** The size of the text. */
  className?: string;
}) {
  return (
    <Text className={className}>
      <Text className={`${className} text-diff-add-foreground`}>+{additions}</Text>{" "}
      <Text className={`${className} text-diff-del-foreground`}>−{deletions}</Text>
    </Text>
  );
}
