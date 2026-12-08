import { Redirect } from "expo-router";

import { useStore } from "@/hooks/use-store";
import { Projects } from "@/screens/account/projects";
import { server } from "@/utils/server";

export default function ProjectsRoute() {
  const current = useStore(server);
  if (current === null) {
    return <Redirect href="/connect" />;
  }

  return <Projects key={current.origin} server={current} />;
}
