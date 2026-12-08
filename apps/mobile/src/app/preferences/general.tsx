import { Redirect } from "expo-router";

import { useStore } from "@/hooks/use-store";
import { General } from "@/screens/account/preferences";
import { server } from "@/utils/server";

export default function GeneralRoute() {
  const current = useStore(server);
  if (current === null) {
    return <Redirect href="/connect" />;
  }

  return <General key={current.origin} server={current} />;
}
