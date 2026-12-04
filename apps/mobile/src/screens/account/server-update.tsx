import type { ClotsClient } from "@clots/client-runtime";
import { isNewerVersion, type BotSummary, type UpdateInfo } from "@clots/contracts";
import { useEffectEvent, useState } from "react";
import { ArrowUp, RotateCw, Server as ServerIcon, type LucideIcon } from "lucide-react-native";
import { Pressable, View } from "react-native";
import Animated from "react-native-reanimated";

import { Character } from "@/components/character";
import { Spinner } from "@/components/ui/spinner";
import { Text } from "@/components/ui/text";
import { useCssVariable } from "@/hooks/use-css-variable";
import { useMountEffect } from "@/hooks/use-mount-effect";
import { useStore } from "@/hooks/use-store";
import { translucent } from "@/utils/translucent";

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
  useMountEffect(() => {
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
  });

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

/** Shows the step of an update in the place of the button. */
function Step({ label, running = false }: { label: string; running?: boolean }) {
  return (
    <View className="h-8 flex-row items-center gap-1.5 px-2.5">
      {running && <Spinner size={14} />}
      <Text className="text-[13px] text-muted-foreground">{label}</Text>
    </View>
  );
}

/** Starts or repeats the update, as a ghost button at the end of the row. */
function RowButton({
  label,
  icon: Icon,
  onPress,
}: {
  label: string;
  icon: LucideIcon;
  onPress: () => void;
}) {
  const foreground = useCssVariable("--foreground");

  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      // The button is lower than a touch target, so the touch area reaches past it.
      hitSlop={6}
      className="h-8 flex-row items-center gap-1.5 rounded-[10px] px-2.5 active:bg-muted"
    >
      <Text className="text-sm font-medium text-foreground">{label}</Text>
      <Icon size={14} color={foreground} />
    </Pressable>
  );
}

/**
 * Shows the update of one server, with the button that installs it. The row shows only while the
 * server offers an update or installs one, as in the web client.
 */
export function ServerUpdate({ name, client }: { name: string; client: ClotsClient }) {
  const bots = useStore(client.bots);
  const { info, phase, updateServer } = useServerUpdate(client);
  const muted = useCssVariable("--muted");
  const mutedForeground = useCssVariable("--muted-foreground");
  const foreground = useCssVariable("--foreground");
  const latest = info?.latest;
  const available = latest !== undefined && isNewerVersion(latest.version, info!.current);
  // Only a server that runs as an installed service can install the release itself.
  const offered = phase.name === "idle" && available && info!.serverUpdate;
  const running = phase.name === "downloading" || phase.name === "restarting";

  if (info === undefined || (!offered && phase.name === "idle")) {
    return null;
  }

  const working = bots.filter((bot) => bot.status === "working");
  const waiting = bots.filter((bot) => bot.status === "waiting");
  const target = phase.name === "idle" || phase.name === "failed" ? latest?.version : phase.target;

  return (
    <View
      className="mt-1 rounded-xl py-2 pr-2 pl-2.5"
      style={{ backgroundColor: translucent(muted, 0.6) }}
    >
      <View className="flex-row items-center gap-2.5">
        <ServerIcon size={18} color={mutedForeground} />
        <Text numberOfLines={1} className="min-w-0 flex-1 text-[15px] font-medium text-foreground">
          {name}
          <Text className="text-sm font-normal text-muted-foreground tabular-nums">
            {`  ${info.current} → ${target ?? ""}`}
          </Text>
        </Text>
        {offered && <RowButton label="Update" icon={ArrowUp} onPress={() => void updateServer()} />}
        {phase.name === "failed" && (
          <RowButton label="Try again" icon={RotateCw} onPress={() => void updateServer()} />
        )}
        {running && (
          <Step running label={phase.name === "downloading" ? "Downloading" : "Restarting"} />
        )}
        {phase.name === "done" && <Step label="Updated" />}
      </View>

      {/* What stands under the row starts at its label: the icon and the gap. */}
      <View className="gap-1.5 pl-7">
        {(running || phase.name === "done") && (
          <View
            className="mt-1.5 h-1 overflow-hidden rounded-full"
            style={{ backgroundColor: translucent(foreground, 0.1) }}
          >
            <Animated.View
              className="h-full rounded-full bg-attention"
              style={{
                width: running ? "60%" : "100%",
                transitionProperty: "width",
                transitionDuration: 300,
                transitionTimingFunction: "ease-out",
              }}
            />
          </View>
        )}
        {phase.name === "failed" && (
          <Text className="mt-1.5 text-xs text-muted-foreground">{phase.message}</Text>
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
    </View>
  );
}
