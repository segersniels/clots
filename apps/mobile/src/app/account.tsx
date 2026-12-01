import { Redirect } from "expo-router";

import { useStore } from "@/hooks/use-store";
import { Account } from "@/screens/account";
import { server } from "@/utils/server";

export default function AccountRoute() {
  const current = useStore(server);
  if (current === null) {
    return <Redirect href="/connect" />;
  }

  return <Account key={current.origin} server={current} />;
}
