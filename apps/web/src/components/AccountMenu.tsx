import { COLOR_HEX } from "@clots/character";
import { normalizeServerUrl, type Account, type UsageWindow } from "@clots/contracts";
import { cn } from "cn";
import {
  ChevronRightIcon,
  ContrastIcon,
  GaugeIcon,
  MonitorIcon,
  MoonIcon,
  SettingsIcon,
  SunIcon,
  type LucideIcon,
} from "lucide-react";
import { lazy, Suspense, useState } from "react";

import { client, isDesktopLocal, servers, useStore } from "@/client.ts";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Spinner } from "@/components/ui/spinner";
import { useMountEffect } from "@/hooks/use-mount-effect";
import { currentTheme, setTheme, type Theme } from "@/lib/color-scheme.ts";
import { closePreferences, openPreferences, preferencesPlace } from "@/lib/preferences-page.ts";
import {
  formatReset,
  highestOf,
  initialsOf,
  levelOf,
  meterLabel,
  type UsageLevel,
} from "@clots/client-runtime";
import { Collapse } from "./Collapse.tsx";

/** Loaded on first open so settings screens and QR code generation stay out of the initial bundle. */
const PreferencesDialog = lazy(() =>
  import("./Preferences.tsx").then((module) => ({ default: module.PreferencesDialog })),
);

/** The look of a row in the account menu: the plan row and Preferences. */
const MENU_ROW =
  "flex min-h-9 items-center gap-2.5 rounded-[10px] px-2.5 text-left outline-none transition-[background-color,box-shadow] duration-150 focus-visible:bg-muted focus-visible:ring-1 focus-visible:ring-ring/40";

/** How often the client refreshes account usage in the background while visible. Opening the menu also refreshes at once. */
const CHECK_INTERVAL_MS = 5 * 60_000;

/**
 * Lists the servers that onboarding adds. The desktop app opens its own page with an `?addServer=`
 * for each. Other pages ignore them, so a link cannot add a server. The list is read when the page
 * loads, because the start redirect to the last bot drops the search.
 */
const SERVERS_TO_ADD: Array<string> = isDesktopLocal()
  ? new URLSearchParams(location.search).getAll("addServer")
  : [];

/** The text color of a level. Light mode needs a darker shade of the palette color to stay readable on white. */
const LEVEL_TEXT: Record<UsageLevel, string> = {
  normal: "text-muted-foreground",
  near: "text-[#b07610] dark:text-[#f5a524]",
  critical: "text-[#d63c3c] dark:text-[#ef4444]",
};

/** The bar and ring color of a level, from the character palette. A normal level uses the theme's own color. */
const LEVEL_COLOR: Record<UsageLevel, string | undefined> = {
  normal: undefined,
  near: COLOR_HEX.amber,
  critical: COLOR_HEX.red,
};

const THEMES: ReadonlyArray<{ value: Theme; label: string; icon: LucideIcon }> = [
  { value: "system", label: "System", icon: MonitorIcon },
  { value: "light", label: "Light", icon: SunIcon },
  { value: "dark", label: "Dark", icon: MoonIcon },
];

/** Names a window in the tooltip, such as "this week". */
const shortLabel = (window: UsageWindow) =>
  window.kind === "session" ? "this session" : meterLabel(window).replace(/^This/, "this");

/** Asks the server for its account and usage when it mounts, and again every 5 minutes while `poll` is set and the tab is visible. */
function AccountRequest({
  poll,
  onAccount,
}: {
  poll: boolean;
  onAccount: (account: Account) => void;
}) {
  useMountEffect(() => {
    const request = () => void client.getAccount().then(onAccount, () => undefined);

    if (!poll) {
      request();

      return;
    }

    let timer: ReturnType<typeof setTimeout> | undefined;
    let lastFetchedAt = 0;

    const stop = () => {
      clearTimeout(timer);
      timer = undefined;
    };

    const schedule = () => {
      stop();
      if (document.visibilityState === "hidden") {
        return;
      }

      const remaining = Math.max(0, CHECK_INTERVAL_MS - (Date.now() - lastFetchedAt));
      timer = setTimeout(fetchNow, remaining);
    };

    const fetchNow = () => {
      lastFetchedAt = Date.now();
      request();
      schedule();
    };

    if (document.visibilityState !== "hidden") {
      fetchNow();
    }

    document.addEventListener("visibilitychange", schedule);

    return () => {
      stop();
      document.removeEventListener("visibilitychange", schedule);
    };
  });

  return null;
}

/** A circle with the account's initials, ringed by the use of the limit that is closest to its end. */
function UsageGauge({
  initials,
  window,
  dimmed,
}: {
  initials: string;
  window: UsageWindow | undefined;
  dimmed: boolean;
}) {
  const radius = 14.5;
  const length = 2 * Math.PI * radius;
  const percent = Math.min(100, window?.percent ?? 0);
  const color = LEVEL_COLOR[levelOf(window)];

  return (
    <span className="relative size-8 shrink-0">
      <svg
        viewBox="0 0 32 32"
        className={cn(
          "absolute inset-0 -rotate-90 transition-opacity duration-200",
          dimmed && "opacity-55",
        )}
        aria-hidden
      >
        <circle
          cx="16"
          cy="16"
          r={radius}
          fill="none"
          strokeWidth="3"
          className="stroke-muted-foreground/22"
        />
        {percent > 0 && (
          <circle
            cx="16"
            cy="16"
            r={radius}
            fill="none"
            strokeWidth="3"
            strokeLinecap="round"
            strokeDasharray={length}
            strokeDashoffset={length * (1 - percent / 100)}
            className={cn(
              "transition-[stroke-dashoffset,stroke] duration-600 ease-out motion-reduce:transition-none",
              color === undefined && "stroke-muted-foreground",
            )}
            style={{ stroke: color }}
          />
        )}
      </svg>
      <span className="absolute inset-1 flex items-center justify-center rounded-full bg-muted text-[10.5px] font-semibold uppercase">
        {initials}
      </span>
    </span>
  );
}

/** One usage limit: its name and percentage, a bar, and when it resets. */
function UsageMeter({ window }: { window: UsageWindow }) {
  const level = levelOf(window);

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-baseline justify-between gap-3 text-[0.8125rem]">
        <span className="truncate text-muted-foreground">{meterLabel(window)}</span>
        <span className={cn("tabular-nums", LEVEL_TEXT[level])}>{Math.round(window.percent)}%</span>
      </div>
      <div className="h-[3px] overflow-hidden rounded-full bg-muted">
        <div
          className={cn(
            "h-full rounded-full",
            LEVEL_COLOR[level] === undefined && "bg-foreground/60",
          )}
          style={{
            width: `${Math.min(100, window.percent)}%`,
            backgroundColor: LEVEL_COLOR[level],
          }}
        />
      </div>
      {window.resetsAt !== null && (
        <p className="text-xs text-muted-foreground tabular-nums">{formatReset(window.resetsAt)}</p>
      )}
    </div>
  );
}

/** A grey bar in place of text that is not there yet. */
function Skeleton({ className }: { className: string }) {
  return (
    <span
      className={cn(
        "block animate-pulse rounded-full bg-muted motion-reduce:animate-none",
        className,
      )}
    />
  );
}

/** Switches the theme of this device between the system setting, light and dark. */
function ThemeToggle() {
  const [theme, setShownTheme] = useState(currentTheme);

  return (
    <div role="radiogroup" aria-label="Theme" className="flex rounded-lg bg-muted/70 p-0.5">
      {THEMES.map(({ value, label, icon: Icon }) => (
        <button
          key={value}
          type="button"
          role="radio"
          aria-checked={theme === value}
          aria-label={label}
          title={label}
          onClick={() => {
            setTheme(value);
            setShownTheme(value);
          }}
          className="flex h-6 w-7 items-center justify-center rounded-md text-muted-foreground outline-none transition-[background-color,color,box-shadow] duration-150 hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring/40 aria-checked:bg-popover aria-checked:text-foreground aria-checked:shadow-sm"
        >
          <Icon className="size-3.5" />
        </button>
      ))}
    </div>
  );
}

/** The plan row: the plan and the use of the limit closest to its end. A click unfolds every limit. */
function UsageRow({ account }: { account: Account | undefined }) {
  const [open, setOpen] = useState(false);
  const usage = account?.usage ?? [];
  const highest = highestOf(usage);

  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        disabled={highest === undefined}
        onClick={() => setOpen(!open)}
        className={cn(MENU_ROW, "enabled:hover:bg-muted")}
      >
        <GaugeIcon className="size-4 shrink-0 text-muted-foreground" />
        {account === undefined ? (
          <Skeleton className="h-3.5 w-14" />
        ) : (
          <span className="truncate">{account.plan}</span>
        )}
        <span className={cn("ml-auto shrink-0 tabular-nums", LEVEL_TEXT[levelOf(highest)])}>
          {highest === undefined
            ? account !== undefined && "Usage unknown"
            : `${Math.round(highest.percent)}% used`}
        </span>
        {highest !== undefined && (
          <ChevronRightIcon
            className={cn(
              "-mr-1 size-4 shrink-0 text-muted-foreground transition-transform duration-200 ease-out motion-reduce:transition-none",
              open && "rotate-90",
            )}
          />
        )}
      </button>
      <Collapse open={open}>
        <div className="flex flex-col gap-2.5 pt-1 pr-2.5 pb-2 pl-[2.375rem]">
          {usage.map((window) => (
            <UsageMeter key={`${window.kind}-${window.model ?? ""}`} window={window} />
          ))}
        </div>
      </Collapse>
    </>
  );
}

/**
 * The account circle at the bottom of the sidebar. Its ring shows the limit that is closest to its
 * end, and its menu shows the Claude account of the server, the plan's limits, and the notifications
 * and theme of this device. While the client has no connection, the circle dims and keeps the last
 * known numbers.
 */
export function AccountMenu({
  connected,
  connecting,
  open,
  onOpenChange,
}: {
  connected: boolean;
  connecting: boolean;
  /** The search opens the menu too, so the sidebar owns whether it is open. */
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [account, setAccount] = useState<Account>();
  const preferences = useStore(preferencesPlace);
  // Stays mounted after the first open so closing transitions play cleanly without reloading.
  const [preferencesLoaded, setPreferencesLoaded] = useState(preferences.open);
  if (preferences.open && !preferencesLoaded) {
    setPreferencesLoaded(true);
  }

  const [addServerOpen, setAddServerOpen] = useState(false);
  const [addressToRetry, setAddressToRetry] = useState<string>();
  const [serverMode, setServerMode] = useState<"local" | "remote">();
  const highest = highestOf(account?.usage);

  // Only the app that runs the server on this machine sets how other devices reach it. An app with a server of another machine only can set one up. Every app shows its servers.
  useMountEffect(() => {
    void window.clotsApp?.serverMode?.().then((mode) => setServerMode(mode));
  });

  /** Sets up a server on this machine. The app then opens it with the servers of this page added. */
  const runOnThisMachine = () =>
    void window.clotsApp?.runOnThisMachine?.(servers.list.get().map((server) => server.key));

  // Server → Run Bots on This Machine… in the app menu does the same as the row in Preferences.
  useMountEffect(() => window.clotsApp?.onRunOnThisMachine?.(runOnThisMachine));

  // Server → Add Server… in the app menu opens Servers with the paste row.
  useMountEffect(() =>
    window.clotsApp?.onAddServer?.(() => {
      setAddServerOpen(true);
      openPreferences("servers");
    }),
  );

  /**
   * Adds onboarding's servers as the paste row does, one after the other, with their bots working
   * together. The first failed add opens the paste row with its address, so the operator can try again.
   */
  const addServers = async (addresses: ReadonlyArray<string>) => {
    const failed: Array<string> = [];

    for (const address of addresses) {
      const added = await servers.add(address).then(
        () => true,
        () => false,
      );

      if (!added) {
        failed.push(address);

        continue;
      }

      await servers.linkWithOthers(normalizeServerUrl(address));
    }

    const [firstFailed] = failed;

    if (firstFailed !== undefined) {
      setAddressToRetry(firstFailed);
      setAddServerOpen(true);
    }
  };

  // Onboarding's servers are added once: the list empties, so a second mount adds nothing. The addresses leave the page's URL, so a reload does not add them again.
  useMountEffect(() => {
    const addresses = SERVERS_TO_ADD.splice(0);

    if (addresses.length === 0) {
      return;
    }

    openPreferences("servers");
    history.replaceState(history.state, "", location.pathname);
    void addServers(addresses);
  });

  return (
    <div className="flex min-w-0 items-center gap-2">
      {/* The client asks again each minute while it is connected. */}
      {connected && <AccountRequest poll onAccount={setAccount} />}
      {/* The menu shows fresh numbers on each open, however it opens. */}
      {connected && open && <AccountRequest poll={false} onAccount={setAccount} />}
      <Popover open={open} onOpenChange={onOpenChange}>
        <PopoverTrigger
          render={
            <button
              type="button"
              aria-label="Account"
              title={
                highest === undefined
                  ? undefined
                  : `${Math.round(highest.percent)}% used · ${shortLabel(highest)}`
              }
              className="flex rounded-full outline-none transition-[scale,box-shadow] duration-150 ease-out focus-visible:ring-1 focus-visible:ring-ring/40 active:scale-[0.96] motion-reduce:active:scale-100"
            />
          }
        >
          <UsageGauge initials={initialsOf(account)} window={highest} dimmed={connecting} />
        </PopoverTrigger>
        {/* Only a keyboard open moves focus to the first row. A pointer open leaves every row unhighlighted. */}
        <PopoverContent
          side="top"
          align="start"
          sideOffset={8}
          initialFocus={(openType) => openType === "keyboard"}
          className="w-64 gap-0.5 rounded-2xl p-1.5 shadow-lg"
        >
          <div className="min-w-0 px-2.5 pt-1.5 pb-2">
            {account === undefined ? (
              <Skeleton className="h-4 w-32" />
            ) : (
              <>
                <p className="truncate font-medium">
                  {account.name ?? account.email ?? "Claude account"}
                </p>
                {account.name !== null && account.email !== null && (
                  <p className="truncate text-xs text-muted-foreground">{account.email}</p>
                )}
              </>
            )}
          </div>
          <div className="mx-2.5 mb-1 h-px bg-foreground/7" />
          <UsageRow account={account} />
          <div className="flex min-h-9 items-center gap-2.5 rounded-[10px] px-2.5">
            <ContrastIcon className="size-4 shrink-0 text-muted-foreground" />
            <span>Theme</span>
            <span className="ml-auto">
              <ThemeToggle />
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              onOpenChange(false);
              openPreferences("general");
            }}
            className={cn(MENU_ROW, "hover:bg-muted")}
          >
            <SettingsIcon className="size-4 shrink-0 text-muted-foreground" />
            <span>Preferences</span>
            <ChevronRightIcon className="-mr-1 ml-auto size-4 shrink-0 text-muted-foreground" />
          </button>
        </PopoverContent>
      </Popover>
      {preferencesLoaded && (
        <Suspense fallback={null}>
          <PreferencesDialog
            open={preferences.open}
            onOpenChange={(open) => {
              if (!open) {
                closePreferences();
              }

              setAddServerOpen(false);
              setAddressToRetry(undefined);
            }}
            serverMode={serverMode}
            onRunOnThisMachine={runOnThisMachine}
            addServerOpen={addServerOpen}
            {...(addressToRetry === undefined ? {} : { addressToRetry })}
          />
        </Suspense>
      )}
      {/* The spinner fades in after a moment, so a fast reconnect shows nothing. The fade stays with reduced motion, so the delay does too. */}
      {connecting && (
        <span className="inline-flex animate-in fade-in [animation-delay:400ms] [animation-fill-mode:backwards]">
          <Spinner
            aria-label="Connecting"
            title="Connecting"
            className="size-3.5 text-muted-foreground motion-reduce:animate-none"
          />
        </span>
      )}
    </div>
  );
}
