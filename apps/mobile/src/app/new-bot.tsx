import { Redirect, useLocalSearchParams } from "expo-router";

import { useStore } from "@/hooks/use-store";
import { NewBot } from "@/screens/new-bot";
import { server } from "@/utils/server";

export default function NewBotRoute() {
  const { projectId, name, templates } = useLocalSearchParams<{
    projectId?: string;
    name?: string;
    templates?: string;
  }>();
  const current = useStore(server);
  if (current === null) {
    return <Redirect href="/connect" />;
  }

  return (
    <NewBot
      server={current}
      projectId={projectId ?? null}
      proposedName={name ?? ""}
      startOnTemplates={templates === "true"}
    />
  );
}
