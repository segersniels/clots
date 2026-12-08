import {
  linkFailureText,
  makeStore,
  serverPairs,
  addFailureText,
  isAppServer,
  type AddServerFailure,
  type AppServer,
  type LinkFailure,
  type ServerPair,
} from "@clots/client-runtime";
import { normalizeServerUrl, type ServerLink } from "@clots/contracts";
import { ArrowLeftRight, Check, Plus, RefreshCw, X } from "lucide-react-native";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, View } from "react-native";
import Animated, { Easing, FadeIn, FadeOut, ReduceMotion } from "react-native-reanimated";

import { registerPhone, unregisterPhone } from "@/components/bot-notifications";
import { Button } from "@/components/ui/button";
import { SheetControl, SheetRows } from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { Text } from "@/components/ui/text";
import { useCssVariable } from "@/hooks/use-css-variable";
import { useMountEffect } from "@/hooks/use-mount-effect";
import { useStore } from "@/hooks/use-store";
import { switchServer, type Server } from "@/utils/server";
import { translucent } from "@/utils/translucent";

import { PreferencesPage } from "./page-header";

/** A line under a list: an error of the last action, or a note. */
type Line = { readonly kind: "error" | "note"; readonly text: string } | null;

/**
 * Keeps what an add leaves for this section, because the connect screen adds the server while the
 * section is closed: the server that the add links, the line after the pairs, and the servers that
 * the new server is linked to.
 */
const lastAdd = makeStore<{
  readonly linkingKey: string | null;
  readonly pairLine: Line;
  readonly suggestions: ReadonlyArray<ServerLink>;
}>({ linkingKey: null, pairLine: null, suggestions: [] });

/** How long a removed server gets to take this phone's push token out before its connection closes. */
const UNREGISTER_WAIT_MS = 3000;

/** Brings a row in with a fade only. */
const ROW_IN = FadeIn.duration(150)
  .easing(Easing.bezier(0.23, 1, 0.32, 1))
  .reduceMotion(ReduceMotion.System);

/** Takes a row out with a fade only. */
const ROW_OUT = FadeOut.duration(150)
  .easing(Easing.bezier(0.23, 1, 0.32, 1))
  .reduceMotion(ReduceMotion.System);

/**
 * Adds a server to this phone and links it with the other servers when its bots should work with
 * theirs. It rejects with an `AddServerFailure`, and it ends before the link, which this section shows.
 */
export async function addServer(client: Server["client"], address: string, linkTogether: boolean) {
  const suggestions = await client.add(address);
  lastAdd.set((current) => ({ ...current, suggestions }));

  // The phone gets the notifications of each server that it shows.
  registerPhone(client, false).catch(() => undefined);

  if (!linkTogether) {
    return;
  }

  const key = normalizeServerUrl(address);
  const nameOf = (each: string) =>
    client.list.get().find((server) => server.key === each)?.name ?? each;
  lastAdd.set((current) => ({ ...current, linkingKey: key, pairLine: null }));
  void client.linkWithOthers(key).then(([first]) =>
    lastAdd.set((current) => ({
      ...current,
      linkingKey: null,
      pairLine:
        first === undefined
          ? null
          : { kind: "error", text: linkFailureText(first.failure, key, first.toKey, nameOf) },
    })),
  );
}

/**
 * Removes a server from this phone. A removed first server hands its place to the next server, and
 * the last server leaves the phone with none, so the connect screen opens.
 */
function removeServer(
  client: Server["client"],
  server: AppServer,
  router: ReturnType<typeof useRouter>,
) {
  if (!server.primary) {
    // Hiding also stops the server's notifications to this phone, when the server is connected.
    client.hide(server.key);

    return;
  }

  const next = client.list.get().find((each) => !each.primary);
  if (next === undefined) {
    router.dismissAll();
    router.replace("/connect");
  }

  const previous = switchServer(next?.key ?? null);

  // The server stops notifying this phone. An offline server never answers, so the connection closes after a short wait.
  void Promise.race([
    unregisterPhone(client.clientOf(server.key)).catch(() => undefined),
    new Promise((resolve) => setTimeout(resolve, UNREGISTER_WAIT_MS)),
  ]).then(() => previous?.client.dispose());
}

/** The text after the name of a server that is not connected. */
const PHASE_LABELS: Partial<Record<AppServer["state"], string>> = {
  connecting: "connecting…",
  reconnecting: "reconnecting…",
  offline: "offline",
};

/** Shows an error or a note under a list. */
function LineText({ line }: { line: Line }) {
  if (line === null) {
    return null;
  }

  return (
    <Text
      className={`px-1.5 text-[13px] ${line.kind === "error" ? "text-destructive" : "text-muted-foreground"}`}
    >
      {line.text}
    </Text>
  );
}

/** One server of this phone, and the X that removes it from this phone. */
function ServerRow({ client, server }: { client: Server["client"]; server: AppServer }) {
  const router = useRouter();
  const muted = useCssVariable("--muted-foreground");
  const rowBackground = translucent(useCssVariable("--muted"), 0.6);
  const address = server.primary ? server.key : server.url;

  let state: { text: string; className: string } | null = null;
  const label = PHASE_LABELS[server.state];
  if (server.state === "cannot_connect") {
    state = { text: "cannot connect", className: "text-destructive" };
  } else if (label !== undefined) {
    state = { text: label, className: "text-muted-foreground" };
  }

  // An added server that stays away waits minutes between tries, so the operator can ask for one now. The first server tries every few seconds.
  const canRetry =
    !server.primary && (server.state === "offline" || server.state === "cannot_connect");

  return (
    // The class layer ignores an opacity on a color variable, so the background is a style.
    <Animated.View
      entering={ROW_IN}
      exiting={ROW_OUT}
      className="h-11 flex-row items-center gap-1.5 rounded-xl pr-1.5 pl-3"
      style={{ backgroundColor: rowBackground }}
    >
      <Text numberOfLines={1} className="text-[15px] text-foreground">
        {server.name}
      </Text>
      {/**
       * The address gives way first when the row is narrow. The first server shows the address that
       * this phone uses. Another server without remote access has none.
       */}
      {address !== undefined && (
        <Text numberOfLines={1} className="shrink text-[15px] text-muted-foreground">
          {address.replace(/^https?:\/\//, "")}
        </Text>
      )}
      {state !== null && <Text className={`text-[15px] ${state.className}`}>{state.text}</Text>}
      {canRetry && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Retry now"
          onPress={() => client.wake()}
          hitSlop={8}
          className="ml-auto p-1.5"
        >
          <RefreshCw size={16} color={muted} />
        </Pressable>
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Remove from this device"
        onPress={() => removeServer(client, server, router)}
        hitSlop={8}
        className={canRetry ? "p-1.5" : "ml-auto p-1.5"}
      >
        <X size={16} color={muted} />
      </Pressable>
    </Animated.View>
  );
}

/**
 * Two servers and a switch that links them, so their bots can work together. `linking` is true while
 * an add links the pair, and the switch then shows the link in progress, as after a press.
 */
function PairRow({
  client,
  pair,
  linking,
  onLine,
}: {
  client: Server["client"];
  pair: ServerPair;
  linking: boolean;
  onLine: (line: Line) => void;
}) {
  const { a, b, linkedBy } = pair;
  const muted = useCssVariable("--muted-foreground");
  const rowBackground = translucent(useCssVariable("--muted"), 0.6);
  const linked = linkedBy !== null;
  const [wanted, setWanted] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const nameOf = (key: string) => client.list.get().find((each) => each.key === key)?.name ?? key;

  // The switch keeps the new value until the server's list shows it, so it does not flip back for a moment.
  if (wanted !== null && !busy && wanted === linked) {
    setWanted(null);
  }

  const away = [a, b].find((server) => isAppServer(server) && server.state !== "connected") as
    AppServer | undefined;

  let awayText: string | null = null;
  if (away?.state === "offline") {
    awayText = `${away.name} is offline`;
  } else if (away?.state === "cannot_connect") {
    awayText = `${away.name} cannot connect`;
  }

  // An add links only with connected servers, so a pair with a server away is not in progress.
  const inProgress = linking && away === undefined;

  const change = (next: boolean) => {
    onLine(null);
    setWanted(next);
    setBusy(true);
    const done = () => setBusy(false);
    const back = () => setWanted(null);

    if (next && isAppServer(b)) {
      client
        .link(a.key, b.key)
        .catch((failure: LinkFailure) => {
          back();
          onLine({ kind: "error", text: linkFailureText(failure, a.key, b.key, nameOf) });
        })
        .finally(done);

      return;
    }

    if (linkedBy === null) {
      return done();
    }

    const otherName = linkedBy.key === a.key ? b.name : a.name;
    client
      .unlink(linkedBy.key, linkedBy.url)
      .then(({ bothSides }) => {
        if (!bothSides) {
          onLine({
            kind: "note",
            text: `${otherName} did not answer. It still lists ${nameOf(linkedBy.key)} until you unlink it there.`,
          });
        }
      })
      .catch(() => {
        back();
        onLine({ kind: "error", text: `${nameOf(linkedBy.key)} did not answer. Try again.` });
      })
      .finally(done);
  };

  return (
    <View
      className="h-11 flex-row items-center gap-1.5 rounded-xl px-3"
      style={{ backgroundColor: rowBackground }}
    >
      <View className="mr-auto shrink flex-row items-center gap-1.5">
        <Text numberOfLines={1} className="shrink text-[15px] text-foreground">
          {a.name}
        </Text>
        <ArrowLeftRight size={14} color={muted} />
        <Text numberOfLines={1} className="shrink text-[15px] text-foreground">
          {b.name}
        </Text>
        {awayText !== null && (
          <Text numberOfLines={1} className="shrink text-[15px] text-muted-foreground">
            {awayText}
          </Text>
        )}
      </View>
      <Switch
        accessibilityLabel={`Bots of ${a.name} and ${b.name} work together`}
        value={wanted ?? (inProgress || linked)}
        disabled={busy || inProgress || away !== undefined}
        onValueChange={change}
      />
    </View>
  );
}

/** The checkbox that links a new server with the other servers of this phone, so its bots work with theirs. */
export function WorkTogetherCheckbox({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  const muted = useCssVariable("--muted-foreground");
  const foreground = useCssVariable("--foreground");
  const background = useCssVariable("--background");

  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      onPress={() => onChange(!checked)}
      className="h-11 flex-row items-center gap-2"
    >
      <View
        className="size-5 items-center justify-center rounded-[5px] border"
        style={{
          borderColor: checked ? foreground : muted,
          backgroundColor: checked ? foreground : "transparent",
        }}
      >
        {checked && <Check size={14} color={background} strokeWidth={3} />}
      </View>
      <Text className="text-[13px] text-muted-foreground">
        Let its bots work with your other bots
      </Text>
    </Pressable>
  );
}

/** The page of the servers of this phone, with the add action in its header. */
export function ServersPage({ server: { client } }: { server: Server }) {
  const router = useRouter();
  const foreground = useCssVariable("--foreground");

  return (
    <PreferencesPage
      title="Servers"
      right={
        <SheetControl
          accessibilityLabel="Add server"
          onPress={() => {
            // The sheets close, and the connect screen opens over the bot list.
            router.dismissTo("/");
            router.push({ pathname: "/connect", params: { add: "true" } });
          }}
          className="size-11 items-center justify-center"
        >
          <Plus size={22} color={foreground} />
        </SheetControl>
      }
    >
      <SheetRows>
        <Servers client={client} />
      </SheetRows>
    </PreferencesPage>
  );
}

/** The servers of this phone, and the pairs of servers whose bots work together. */
function Servers({ client }: { client: Server["client"] }) {
  const list = useStore(client.list);
  const { linkingKey, pairLine, suggestions } = useStore(lastAdd);
  const [addLine, setAddLine] = useState<Line>(null);
  const setPairLine = (line: Line) => lastAdd.set((current) => ({ ...current, pairLine: line }));

  // A closed section starts again without the lines and the suggestions of the last add.
  useMountEffect(
    () => () => lastAdd.set((current) => ({ ...current, pairLine: null, suggestions: [] })),
  );

  return (
    <View className="gap-1 px-1">
      {list.map((server) => (
        <ServerRow key={server.key} client={client} server={server} />
      ))}
      {suggestions.map((link) => {
        const name = link.name ?? link.url.replace(/^https?:\/\//, "");

        return (
          <Animated.View
            key={link.url}
            entering={ROW_IN}
            exiting={ROW_OUT}
            className="flex-row items-center gap-3 px-1.5"
          >
            <Text className="flex-1 text-[13px] text-muted-foreground">
              {list.at(-1)?.name} is linked to {name}. Add it as well?
            </Text>
            <Button
              variant="outline"
              onPress={() => {
                setAddLine(null);
                lastAdd.set((current) => ({
                  ...current,
                  suggestions: current.suggestions.filter((each) => each.url !== link.url),
                }));
                addServer(client, link.url, true).catch((failure: AddServerFailure) =>
                  setAddLine({ kind: "error", text: addFailureText(failure, link.url) }),
                );
              }}
            >
              Add {name}
            </Button>
          </Animated.View>
        );
      })}
      <LineText line={addLine} />
      {list.length > 1 && (
        <>
          <View className="mt-5 h-8 flex-row items-center px-1.5">
            <Text className="text-[13px] text-muted-foreground">Bots work together</Text>
          </View>
          {serverPairs(list).map((pair) => (
            <PairRow
              key={`${pair.a.key} ${isAppServer(pair.b) ? pair.b.key : pair.b.url}`}
              client={client}
              pair={pair}
              linking={[pair.a, pair.b].some(
                (server) => isAppServer(server) && server.key === linkingKey,
              )}
              onLine={setPairLine}
            />
          ))}
          <LineText line={pairLine} />
        </>
      )}
    </View>
  );
}
