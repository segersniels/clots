import {
  linkFailureText,
  serverPairs,
  type AddServerFailure,
  type AppServer,
  type LinkFailure,
  type ServerPair,
} from "@clots/client-runtime";
import { normalizeServerUrl, type ServerLink } from "@clots/contracts";
import { ArrowLeftRight, Check, ChevronRight, Plus, X } from "lucide-react-native";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { registerPhone, unregisterPhone } from "@/components/bot-notifications";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Text, TextInput } from "@/components/ui/text";
import { useCssVariable } from "@/hooks/use-css-variable";
import { useStore } from "@/hooks/use-store";
import type { Server } from "@/utils/server";
import { translucent } from "@/utils/translucent";

/** A line under a list: an error of the last action, or a note. */
type Line = { readonly kind: "error" | "note"; readonly text: string } | null;

/** The text after the name of a server that is not connected. */
const PHASE_LABELS: Partial<Record<AppServer["state"], string>> = {
  connecting: "connecting…",
  reconnecting: "reconnecting…",
  offline: "offline",
};

/** Checks whether a pair's server is a server of this phone, and not one that only the other server knows. */
const isAppServer = (server: ServerPair["b"]): server is AppServer => "key" in server;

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

/**
 * One server of this phone. Removing it only hides it on this phone. The first server cannot go,
 * and a press on it changes its address.
 */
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

  return (
    // The class layer ignores an opacity on a color variable, so the background is a style.
    <Pressable
      disabled={!server.primary}
      accessibilityRole={server.primary ? "button" : undefined}
      accessibilityHint={server.primary ? "Changes the address of this server" : undefined}
      onPress={() => {
        // The sheet closes, and the screen that changes the address opens over the bot list.
        router.back();
        router.push("/connect");
      }}
      className="h-11 flex-row items-center gap-1.5 rounded-xl pr-1.5 pl-3"
      style={{ backgroundColor: rowBackground }}
    >
      <Text numberOfLines={1} className="text-[15px] text-foreground">
        {server.name}
      </Text>
      {/**
       * The address gives way first when the row is narrow. The first server shows the address that
       * this phone uses, which its press changes. Another server without remote access has none.
       */}
      {address !== undefined && (
        <Text numberOfLines={1} className="shrink text-[15px] text-muted-foreground">
          {address.replace(/^https?:\/\//, "")}
        </Text>
      )}
      {state !== null && <Text className={`text-[15px] ${state.className}`}>{state.text}</Text>}
      {!server.primary && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Remove from this device"
          onPress={() => {
            // The phone stops the notifications of a server that it no longer shows.
            unregisterPhone(client.clientOf(server.key)).catch(() => undefined);
            client.hide(server.key);
          }}
          hitSlop={8}
          className="ml-auto p-1.5"
        >
          <X size={16} color={muted} />
        </Pressable>
      )}
      {server.primary && (
        <View className="ml-auto">
          <ChevronRight size={18} color={muted} />
        </View>
      )}
    </Pressable>
  );
}

/** Two servers and a switch that links them, so their bots can work together. */
function PairRow({
  client,
  pair,
  onLine,
}: {
  client: Server["client"];
  pair: ServerPair;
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
        value={wanted ?? linked}
        disabled={busy || away !== undefined}
        onValueChange={change}
      />
    </View>
  );
}

/** The servers of this phone, and the pairs of servers whose bots work together. */
export function Servers({ client }: { client: Server["client"] }) {
  const list = useStore(client.list);
  const muted = useCssVariable("--muted-foreground");
  const foreground = useCssVariable("--foreground");
  const background = useCssVariable("--background");
  const [adding, setAdding] = useState(false);
  const [address, setAddress] = useState("");
  const [together, setTogether] = useState(true);
  const [busy, setBusy] = useState(false);
  const [addLine, setAddLine] = useState<Line>(null);
  const [pairLine, setPairLine] = useState<Line>(null);
  const [suggestions, setSuggestions] = useState<ReadonlyArray<ServerLink>>([]);
  const nameOf = (key: string) => client.list.get().find((each) => each.key === key)?.name ?? key;

  /** Adds a server, and links it with the other servers when its bots should work with theirs. */
  const add = (target: string, linkTogether: boolean) => {
    setBusy(true);
    setAddLine(null);
    client
      .add(target)
      .then(async (found) => {
        setSuggestions(found);
        setAddress("");
        setAdding(false);

        // The phone gets the notifications of each server that it shows.
        registerPhone(client, false).catch(() => undefined);

        if (linkTogether) {
          const key = normalizeServerUrl(target);
          const [first] = await client.linkWithOthers(key);
          setPairLine(
            first === undefined
              ? null
              : { kind: "error", text: linkFailureText(first.failure, key, first.toKey, nameOf) },
          );
        }
      })
      .catch((failure: AddServerFailure) =>
        setAddLine({
          kind: "error",
          text:
            failure === "outdated"
              ? `Update ${target.trim()} first. It is older than this app.`
              : "clots did not answer at this address.",
        }),
      )
      .finally(() => setBusy(false));
  };

  return (
    <View className="gap-1 px-1 pt-3">
      <View className="h-8 flex-row items-center justify-between px-1.5">
        <Text className="text-[13px] text-muted-foreground">Servers</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Add server"
          onPress={() => {
            setTogether(true);
            setAdding(true);
          }}
          hitSlop={8}
        >
          <Plus size={18} color={muted} />
        </Pressable>
      </View>
      {list.map((server) => (
        <ServerRow key={server.key} client={client} server={server} />
      ))}
      {adding && (
        <>
          <View className="flex-row items-center gap-2 rounded-xl bg-muted pr-1.5 pl-3">
            <TextInput
              autoFocus
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              value={address}
              onChangeText={setAddress}
              onSubmitEditing={() => address.trim() !== "" && add(address, together)}
              placeholder="Paste the address of another clots"
              className="h-11 flex-1 text-[15px] text-foreground"
            />
            <Button disabled={address.trim() === "" || busy} onPress={() => add(address, together)}>
              Add
            </Button>
          </View>
          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: together }}
            onPress={() => setTogether(!together)}
            className="h-11 flex-row items-center gap-2 px-1.5"
          >
            <View
              className="size-5 items-center justify-center rounded-[5px] border"
              style={{
                borderColor: together ? foreground : muted,
                backgroundColor: together ? foreground : "transparent",
              }}
            >
              {together && <Check size={14} color={background} strokeWidth={3} />}
            </View>
            <Text className="text-[13px] text-muted-foreground">
              Let its bots work with your other bots
            </Text>
          </Pressable>
        </>
      )}
      {suggestions.map((link) => {
        const name = link.name ?? link.url.replace(/^https?:\/\//, "");

        return (
          <View key={link.url} className="flex-row items-center gap-3 px-1.5">
            <Text className="flex-1 text-[13px] text-muted-foreground">
              {list.at(-1)?.name} is linked to {name}. Add it as well?
            </Text>
            <Button
              variant="outline"
              onPress={() => {
                setSuggestions((current) => current.filter((each) => each.url !== link.url));
                add(link.url, true);
              }}
            >
              Add {name}
            </Button>
          </View>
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
              onLine={setPairLine}
            />
          ))}
          <LineText line={pairLine} />
        </>
      )}
    </View>
  );
}
