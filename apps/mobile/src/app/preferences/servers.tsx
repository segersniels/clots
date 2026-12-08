import { Redirect } from "expo-router";

import { useStore } from "@/hooks/use-store";
import { ServersPage } from "@/screens/account/servers";
import { server } from "@/utils/server";

export default function ServersRoute() {
  const current = useStore(server);
  if (current === null) {
    return <Redirect href="/connect" />;
  }

  return <ServersPage key={current.origin} server={current} />;
}
