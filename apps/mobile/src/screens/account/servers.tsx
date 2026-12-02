import type { AddServerFailure, AppServer, LinkFailure } from "@clots/client-runtime";
import type { ServerLink } from "@clots/contracts";
import { ChevronDown, EyeOff, Link2, Plus, X } from "lucide-react-native";
import { useState } from "react";
import { ActivityIndicator, Alert, Pressable, View } from "react-native";

import { registerPhone, unregisterPhone } from "@/components/bot-notifications";
import { Button } from "@/components/ui/button";
import { NativeMenu } from "@/components/ui/native-menu";
import { Text, TextInput } from "@/components/ui/text";
import { useCssVariable } from "@/hooks/use-css-variable";
import { useStore } from "@/hooks/use-store";
import type { Server } from "@/utils/server";

/** The line under the list: an error of the last action, or a note. */
type Line = { readonly kind: "error" | "note"; readonly text: string } | null;

/** Gives the name that this phone shows for a linked server. */
const linkName = (link: ServerLink, list: ReadonlyArray<AppServer>) =>
  list.find((server) => server.info?.url === link.url)?.name ??
  link.name ??
  link.url.replace(/^https?:\/\//, "");

/** One server of this phone: its state, its links, and the actions on them. */
function ServerCard({
  client,
  server,
  list,
  onLine,
}: {
  client: Server["client"];
  server: AppServer;
  list: ReadonlyArray<AppServer>;
  onLine: (line: Line) => void;
}) {
  const [open, setOpen] = useState(false);
  const [linkingTo, setLinkingTo] = useState<string | null>(null);
  const muted = useCssVariable("--muted-foreground");
  const links = server.info?.links ?? [];
  const linkable = list.filter(
    (other) =>
      other.key !== server.key &&
      other.state !== "cannot_connect" &&
      !links.some((link) => link.url === other.info?.url),
  );
  const nameOf = (key: string) => list.find((each) => each.key === key)?.name ?? key;

  const link = (toKey: string) => {
    onLine(null);
    setLinkingTo(toKey);
    client
      .link(server.key, toKey)
      .catch((failure: LinkFailure) => {
        const other = failure.server === server.key ? toKey : server.key;
        onLine({
          kind: "error",
          text:
            failure.reason === "not_exposed"
              ? `${nameOf(failure.server)} is not exposed over Tailscale, so ${nameOf(other)} cannot reach it. Turn on Expose over Tailscale on ${nameOf(failure.server)}, then link again.`
              : `${nameOf(toKey)} cannot reach ${nameOf(server.key)}.`,
        });
      })
      .finally(() => setLinkingTo(null));
  };

  const confirmUnlink = (target: ServerLink) =>
    Alert.alert(
      `Unlink ${server.name} and ${linkName(target, list)}?`,
      "Their bots can no longer reach each other. Both stay in this app.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Unlink",
          style: "destructive",
          onPress: () => {
            onLine(null);
            client
              .unlink(server.key, target.url)
              .then(({ bothSides }) => {
                if (!bothSides) {
                  onLine({
                    kind: "note",
                    text: `${linkName(target, list)} did not answer. It still lists ${server.name} until you unlink it there.`,
                  });
                }
              })
              .catch(() => onLine({ kind: "error", text: `${server.name} did not answer.` }));
          },
        },
      ],
    );

  let state: { text: string; className: string } | null = null;
  if (server.state === "offline") {
    state = { text: "offline", className: "text-muted-foreground" };
  } else if (server.state === "cannot_connect") {
    state = { text: "cannot connect", className: "text-destructive" };
  }

  return (
    <View className={`rounded-xl bg-muted/60 ${open ? "pb-1.5" : ""}`}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(!open)}
        className="h-11 flex-row items-center gap-1.5 pr-3 pl-3"
      >
        <Text numberOfLines={1} className="shrink text-[15px] text-foreground">
          {server.name}
        </Text>
        {state !== null && <Text className={`text-[15px] ${state.className}`}>{state.text}</Text>}
        <View className="ml-auto flex-row items-center gap-1">
          {!open && links.length > 0 && (
            <>
              <Link2 size={14} color={muted} />
              <Text className="mr-1 text-[13px] text-muted-foreground">{links.length}</Text>
            </>
          )}
          <View style={{ transform: [{ rotate: open ? "180deg" : "0deg" }] }}>
            <ChevronDown size={18} color={muted} />
          </View>
        </View>
      </Pressable>
      {open && (
        <View className="px-3">
          <Text className="pb-1 text-[13px] text-muted-foreground">
            {links.length > 0
              ? "Its bots can talk with"
              : "Its bots cannot talk with other servers yet."}
          </Text>
          {links.map((each) => (
            <View key={each.url} className="h-11 flex-row items-center gap-2 pl-2">
              <Link2 size={14} color={muted} />
              <Text numberOfLines={1} className="shrink text-[15px] text-foreground">
                {linkName(each, list)}
              </Text>
              {!each.online && <Text className="text-[15px] text-muted-foreground">offline</Text>}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Unlink ${linkName(each, list)}`}
                onPress={() => confirmUnlink(each)}
                hitSlop={8}
                className="ml-auto p-1"
              >
                <X size={16} color={muted} />
              </Pressable>
            </View>
          ))}
          {linkingTo !== null && (
            <View className="h-11 flex-row items-center gap-2 pl-2">
              <ActivityIndicator size="small" color={muted} />
              <Text className="text-[15px] text-muted-foreground">
                Linking with {nameOf(linkingTo)}…
              </Text>
            </View>
          )}
          {linkingTo === null && linkable.length > 0 && (
            <NativeMenu
              actions={linkable.map((other) => ({
                id: other.key,
                title: other.name,
                ...(other.state === "offline"
                  ? { subtitle: "offline", attributes: { disabled: true } }
                  : {}),
              }))}
              onPressAction={(event) => link(event.nativeEvent.event)}
            >
              <View className="h-11 flex-row items-center gap-2 pl-2">
                <Link2 size={14} color={muted} />
                <Text className="text-[15px] text-muted-foreground">Link with…</Text>
              </View>
            </NativeMenu>
          )}
          {!server.primary && (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                // The phone stops the notifications of a server that it no longer shows.
                unregisterPhone(client.clientOf(server.key)).catch(() => undefined);
                client.hide(server.key);
              }}
              className="h-11 flex-row items-center gap-2 pl-2"
            >
              <EyeOff size={14} color={muted} />
              <Text className="text-[15px] text-muted-foreground">Remove from this device</Text>
            </Pressable>
          )}
        </View>
      )}
    </View>
  );
}

/** The servers of this phone and their links. Adding shows a server here only; linking lets their bots talk. */
export function Servers({ client }: { client: Server["client"] }) {
  const list = useStore(client.list);
  const muted = useCssVariable("--muted-foreground");
  const [adding, setAdding] = useState(false);
  const [address, setAddress] = useState("");
  const [busy, setBusy] = useState(false);
  const [line, setLine] = useState<Line>(null);
  const [suggestions, setSuggestions] = useState<ReadonlyArray<ServerLink>>([]);

  const add = (target: string) => {
    setBusy(true);
    setLine(null);
    client
      .add(target)
      .then((found) => {
        setSuggestions(found);
        setAddress("");
        setAdding(false);

        // The phone gets the notifications of each server that it shows.
        registerPhone(client, false).catch(() => undefined);
      })
      .catch((failure: AddServerFailure) =>
        setLine({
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
          onPress={() => setAdding(true)}
          hitSlop={8}
        >
          <Plus size={18} color={muted} />
        </Pressable>
      </View>
      {list.map((server) => (
        <ServerCard key={server.key} client={client} server={server} list={list} onLine={setLine} />
      ))}
      {adding && (
        <View className="flex-row items-center gap-2 rounded-xl bg-muted pr-1.5 pl-3">
          <TextInput
            autoFocus
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            value={address}
            onChangeText={setAddress}
            onSubmitEditing={() => address.trim() !== "" && add(address)}
            placeholder="Paste the address of another clots"
            className="h-11 flex-1 text-[15px] text-foreground"
          />
          <Button disabled={address.trim() === "" || busy} onPress={() => add(address)}>
            Add
          </Button>
        </View>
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
                add(link.url);
              }}
            >
              Add {name}
            </Button>
          </View>
        );
      })}
      {line !== null && (
        <Text
          className={`px-1.5 text-[13px] ${line.kind === "error" ? "text-destructive" : "text-muted-foreground"}`}
        >
          {line.text}
        </Text>
      )}
    </View>
  );
}
