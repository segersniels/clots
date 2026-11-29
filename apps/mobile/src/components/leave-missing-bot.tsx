import { useRouter } from "expo-router";
import { useEffect } from "react";

/** Goes home from the screen of a bot that is gone, for example deleted on another device. */
export function LeaveMissingBot() {
  const router = useRouter();

  useEffect(() => router.dismissTo("/"), [router]);

  return null;
}
