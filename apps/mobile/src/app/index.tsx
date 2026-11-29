import { Redirect } from "expo-router";

import { useStore } from "@/hooks/use-store";
import { BotListScreen } from "@/screens/bot-list/screen";
import { server } from "@/utils/server";

export default function BotsRoute() {
  const current = useStore(server);
  if (current === null) {
    return <Redirect href="/connect" />;
  }

  // The key starts the screen again for another server, so it does not show the account of the last one.
  return <BotListScreen key={current.origin} server={current} />;
}
