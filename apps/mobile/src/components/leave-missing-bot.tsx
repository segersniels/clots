import { useRouter } from "expo-router";

import { useMountEffect } from "@/hooks/use-mount-effect";

/** Goes home from the screen of a bot that is gone, for example deleted on another device. */
export function LeaveMissingBot() {
  const router = useRouter();

  useMountEffect(() => router.dismissTo("/"));

  return null;
}
