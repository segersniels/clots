import type { ClotsClient } from "@clots/client-runtime";
import { isNewerVersion, type BotSummary, type UpdateInfo } from "@clots/contracts";
import { useEffect, useEffectEvent, useState } from "react";
import { ActivityIndicator, View } from "react-native";

import { Character } from "@/components/character";
import { Button } from "@/components/ui/button";
import { useStore } from "@/hooks/use-store";
import { Text } from "@/components/ui/text";

/** How often the client asks the server again for the latest release. */
const CHECK_INTERVAL_MS = 15 * 60_000;

/** How long the finished update stays before the row goes back to the version. */
const DONE_MS = 4000;

/** How long the client waits for the server to come back before it reports a failed update. */
const RESTART_TIMEOUT_MS = 90_000;

type UpdatePhase =
  | { readonly name: "idle" }
  | { readonly name: "downloading"; readonly target: string }
  | { readonly name: "restarting"; readonly target: string }
  | { readonly name: "done"; readonly target: string }
  | { readonly name: "failed"; readonly message: string };

/** Tracks the update of the server. An update runs through download, restart and reconnect. */
function useServerUpdate(client: ClotsClient) {
  const [info, setInfo] = useState<UpdateInfo>();
  const [phase, setPhase] = useState<UpdatePhase>({ name: "idle" });

  /** Shows a phase for `ms`, then moves on to `next`. A phase that came meanwhile stays. */
  const showFor = (shown: UpdatePhase, ms: number, next: UpdatePhase = { name: "idle" }) => {
    setPhase(shown);
    setTimeout(() => setPhase((current) => (current === shown ? next : current)), ms);
  };

  // The restart ends when the client is connected to the new version again.
  const endRestart = useEffectEvent((serverVersion: string) => {
    if (
      phase.name !== "restarting" ||
      serverVersion !== phase.target ||
      client.connection.get() !== "connected"
    ) {
      return;
    }

    showFor({ name: "done", target: phase.target }, DONE_MS);
  });

  // A new connection can mean a new server version, so the client asks again on each one.
  useEffect(() => {
    let connected = false;
    let timer: ReturnType<typeof setInterval> | undefined;
    const check = () =>
      void client.getUpdateInfo().then(
        (found) => {
          setInfo(found);
          endRestart(found.current);
        },
        () => undefined,
      );

    const follow = () => {
      const now = client.connection.get() === "connected";
      if (now === connected) {
        return;
      }

      connected = now;
      clearInterval(timer);
      if (!connected) {
        return;
      }

      check();
      timer = setInterval(check, CHECK_INTERVAL_MS);
    };

    follow();
    const stop = client.connection.subscribe(follow);

    return () => {
      stop();
      clearInterval(timer);
    };
  }, [client]);

  const updateServer = async () => {
    const latest = info?.latest;
    if (latest === undefined) {
      return;
    }

    setPhase({ name: "downloading", target: latest.version });

    try {
      await client.updateServer();
      showFor({ name: "restarting", target: latest.version }, RESTART_TIMEOUT_MS, {
        name: "failed",
        message: "The server did not come back after the restart. Check it on its machine.",
      });
    } catch (error) {
      const message = (error as { message?: unknown }).message;
      setPhase({
        name: "failed",
        message: typeof message === "string" ? message : "The update did not start.",
      });
    }
  };

  return { info, phase, updateServer };
}

/** Names the bots that a restart affects, with the character of a single bot. */
function BotsNote({
  bots,
  one,
  many,
}: {
  bots: ReadonlyArray<BotSummary>;
  one: string;
  many: string;
}) {
  const [first] = bots;

  return (
    <View className="flex-row items-start gap-2">
      {bots.length === 1 && first !== undefined && (
        <Character shape={first.shape} color={first.color} size={16} />
      )}
      <Text className="flex-1 text-xs text-muted-foreground">
        {bots.length === 1 ? `${first?.name} ${one}` : `${bots.length} ${many}`}
      </Text>
    </View>
  );
}

/** Shows the step of a running update in the place of the button. */
function Step({ label, running = false }: { label: string; running?: boolean }) {
  return (
    <View className="h-9 flex-row items-center gap-1.5">
      {running && <ActivityIndicator size="small" />}
      <Text className="text-sm text-muted-foreground">{label}</Text>
    </View>
  );
}

/** Shows the version of the server and, when a newer release exists, the button that installs it. */
export function ServerUpdate({ client }: { client: ClotsClient }) {
  const bots = useStore(client.bots);
  const { info, phase, updateServer } = useServerUpdate(client);
  if (info === undefined) {
    return <View className="h-5 w-24 rounded-full bg-muted" />;
  }

  const { latest } = info;
  const working = bots.filter((bot) => bot.status === "working");
  const waiting = bots.filter((bot) => bot.status === "waiting");
  const available = latest !== undefined && isNewerVersion(latest.version, info.current);
  const running = phase.name === "downloading" || phase.name === "restarting";
  // Only a server that runs as an installed service can install the release itself.
  const offered = phase.name === "idle" && available && info.serverUpdate;

  let status = available ? `Update available · ${latest.version}` : "Up to date";
  if (phase.name === "failed") {
    status = "Update failed";
  }

  return (
    <View className="gap-2">
      <View className="flex-row items-center justify-between gap-3">
        <View className="min-w-0 flex-1">
          <Text className="text-base text-foreground">
            Server <Text className="text-muted-foreground tabular-nums">{info.current}</Text>
          </Text>
          <Text className="text-sm text-muted-foreground">{status}</Text>
        </View>
        {offered && <Button onPress={() => void updateServer()}>Update</Button>}
        {phase.name === "failed" && (
          <Button variant="outline" onPress={() => void updateServer()}>
            Try again
          </Button>
        )}
        {running && (
          <Step running label={phase.name === "downloading" ? "Downloading" : "Restarting"} />
        )}
        {phase.name === "done" && <Step label="Updated" />}
      </View>
      {phase.name === "failed" && (
        <Text className="text-xs text-muted-foreground">{phase.message}</Text>
      )}
      {offered && working.length > 0 && (
        <BotsNote
          bots={working}
          one="is working. It stops and picks up again after the restart, about 10 s."
          many="bots are working. They stop and pick up again after the restart, about 10 s."
        />
      )}
      {offered && waiting.length > 0 && (
        <BotsNote
          bots={waiting}
          one="waits for you. The restart cancels its request."
          many="bots wait for you. The restart cancels their requests."
        />
      )}
    </View>
  );
}
