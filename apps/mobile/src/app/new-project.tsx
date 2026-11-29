import { Redirect } from "expo-router";

import { useStore } from "@/hooks/use-store";
import { NewProject } from "@/screens/new-project";
import { server } from "@/utils/server";

export default function NewProjectRoute() {
  const current = useStore(server);
  if (current === null) {
    return <Redirect href="/connect" />;
  }

  return <NewProject server={current} />;
}
