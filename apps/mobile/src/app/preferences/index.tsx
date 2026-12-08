import { Redirect } from "expo-router";

import { useStore } from "@/hooks/use-store";
import { Preferences } from "@/screens/account/preferences";
import { server } from "@/utils/server";

export default function PreferencesRoute() {
  const current = useStore(server);
  if (current === null) {
    return <Redirect href="/connect" />;
  }

  return <Preferences key={current.origin} server={current} />;
}
