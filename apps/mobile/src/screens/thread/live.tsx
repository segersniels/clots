import type { ThreadLiveState } from "@clots/contracts";
import { View } from "react-native";

import { Steps } from "./steps";

/** Shows what the bot does right now, after the stored messages: its steps, or that it thinks. */
export function Live({ live }: { live: ThreadLiveState }) {
  const runningStep = live.steps.find((step) => step.status === "running");
  // Between two tool calls, and before the first one, the bot thinks.
  const thinking = live.status === "working" && runningStep === undefined;
  const lastStep = live.steps.at(-1);

  if (lastStep === undefined && !thinking) {
    return null;
  }

  return (
    <View className="px-1 pt-2">
      <Steps
        steps={live.steps}
        title={runningStep?.title ?? (thinking ? "Thinking" : lastStep!.title)}
        running={runningStep !== undefined || thinking}
        runningKind={runningStep && (runningStep.kind ?? "tool")}
      />
    </View>
  );
}
