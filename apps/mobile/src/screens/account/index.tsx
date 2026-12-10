import { makeStore, type Store } from "@clots/client-runtime";
import type { Account as ClaudeAccount } from "@clots/contracts";
import { useRouter } from "expo-router";
import { ChevronRight, Contrast, Settings } from "lucide-react-native";
import { View } from "react-native";

import { SheetRow, SheetRowLabel, SheetRows } from "@/components/ui/sheet";
import { Text } from "@/components/ui/text";
import { useCssVariable } from "@/hooks/use-css-variable";
import { useMountEffect } from "@/hooks/use-mount-effect";
import { useStore } from "@/hooks/use-store";
import { appFocused } from "@/utils/app-focus";
import type { Server } from "@/utils/server";
import { translucent } from "@/utils/translucent";

import { ServerUpdate } from "./server-update";
import { ThemeToggle } from "./theme-toggle";
import { PlanRow } from "./usage";

/** How often the phone refreshes account usage in the background while active. Opening the sheet also refreshes at once. */
const CHECK_INTERVAL_MS = 5 * 60_000;

interface AccountEntry {
  readonly store: Store<ClaudeAccount | undefined>;
  /** Requests fresh account data immediately when connected and resets the background timer. */
  refresh(): void;
}

const accountEntries = new WeakMap<Server["client"], AccountEntry>();

/**
 * Shares one account store and foreground refresh timer per server client across screens, avoiding
 * duplicate timers when the bot list and account sheet are mounted together and pausing polls while
 * the app is backgrounded or disconnected.
 */
const accountEntryFor = (client: Server["client"]): AccountEntry => {
  const existing = accountEntries.get(client);
  if (existing !== undefined) {
    return existing;
  }

  let lastFetchedAt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let schedule: (() => void) | undefined;

  const store = makeStore<ClaudeAccount | undefined>(undefined, () => {
    const stopTimer = () => {
      clearTimeout(timer);
      timer = undefined;
    };

    schedule = () => {
      stopTimer();
      if (client.connection.get() !== "connected" || !appFocused.get()) {
        return;
      }

      const remaining = Math.max(0, CHECK_INTERVAL_MS - (Date.now() - lastFetchedAt));
      timer = setTimeout(requestNow, remaining);
    };

    const stopConnection = client.connection.subscribe(schedule);
    const stopFocus = appFocused.subscribe(schedule);
    schedule();

    return () => {
      stopTimer();
      stopConnection();
      stopFocus();
      schedule = undefined;
    };
  });

  const requestNow = () => {
    if (client.connection.get() !== "connected") {
      return;
    }

    lastFetchedAt = Date.now();
    void client.getAccount().then(
      (account) => store.set(() => account),
      () => undefined,
    );
    schedule?.();
  };

  const entry: AccountEntry = { store, refresh: requestNow };
  accountEntries.set(client, entry);

  return entry;
};

/** Keeps the Claude account of the server with the usage of its plan, shared across mounted screens. */
export function useAccount(
  client: Server["client"],
  options?: { readonly refreshOnMount?: boolean },
) {
  const entry = accountEntryFor(client);
  const account = useStore(entry.store);

  useMountEffect(() => {
    if (options?.refreshOnMount) {
      entry.refresh();
    }
  });

  return account;
}

/**
 * Shows the account in a sheet over the bot list, as the web client shows it in a menu over the
 * sidebar: the Claude account of the server, its plan, the theme, the preferences of this phone, and
 * the update of each server that has one.
 */
export function Account({ server: { client } }: { server: Server }) {
  const account = useAccount(client, { refreshOnMount: true });
  const connection = useStore(client.connection);
  const servers = useStore(client.list);
  const router = useRouter();
  const foreground = useCssVariable("--foreground");
  const mutedForeground = useCssVariable("--muted-foreground");
  let secondLine = account?.name == null ? null : account.email;
  if (connection !== "connected") {
    secondLine = "Connecting…";
  }

  return (
    <SheetRows>
      <View className="px-2.5 pt-1.5 pb-2">
        {account === undefined ? (
          <View className="my-[3px] h-4 w-32 rounded-full bg-muted" />
        ) : (
          <Text numberOfLines={1} className="text-base leading-[22px] font-medium text-foreground">
            {account.name ?? account.email ?? "Claude account"}
          </Text>
        )}
        {secondLine !== null && (
          <Text numberOfLines={1} className="text-sm leading-5 text-muted-foreground">
            {secondLine}
          </Text>
        )}
      </View>
      <View
        className="mx-2.5 mb-1 h-px"
        style={{ backgroundColor: translucent(foreground, 0.07) }}
      />

      <PlanRow account={account} />
      <SheetRow>
        <Contrast size={18} color={mutedForeground} />
        <SheetRowLabel>Theme</SheetRowLabel>
        <View className="ml-auto">
          <ThemeToggle />
        </View>
      </SheetRow>
      <SheetRow onPress={() => router.push("/preferences")}>
        <Settings size={18} color={mutedForeground} />
        <SheetRowLabel>Preferences</SheetRowLabel>
        <View className="-mr-1 ml-auto">
          <ChevronRight size={18} color={mutedForeground} />
        </View>
      </SheetRow>
      {/* Each server keeps its row while it is away, so a restart for an update does not remove the row. */}
      {servers.map((appServer) => (
        <ServerUpdate
          key={appServer.key}
          name={appServer.name}
          client={client.clientOf(appServer.key)}
        />
      ))}
    </SheetRows>
  );
}
