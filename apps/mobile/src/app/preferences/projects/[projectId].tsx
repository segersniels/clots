import { Redirect, useLocalSearchParams } from "expo-router";

import { useStore } from "@/hooks/use-store";
import { ProjectFolders } from "@/screens/account/project-folders";
import { server } from "@/utils/server";

export default function ProjectFoldersRoute() {
  const { projectId } = useLocalSearchParams<{ projectId: string }>();
  const current = useStore(server);
  if (current === null) {
    return <Redirect href="/connect" />;
  }

  return <ProjectFolders key={current.origin} server={current} projectId={projectId} />;
}
