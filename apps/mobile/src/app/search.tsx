import { Redirect } from "expo-router";

import { useStore } from "@/hooks/use-store";
import { Search } from "@/screens/search";
import { server } from "@/utils/server";

export default function SearchRoute() {
  const current = useStore(server);
  if (current === null) {
    return <Redirect href="/connect" />;
  }

  return <Search key={current.origin} server={current} />;
}
