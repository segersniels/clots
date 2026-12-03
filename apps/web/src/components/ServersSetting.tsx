import {
  linkFailureText,
  serverPairs,
  addFailureText,
  type AddServerFailure,
  type AppServer,
  type LinkFailure,
  type ServerPair,
} from "@clots/client-runtime";
import { normalizeServerUrl, type ServerLink } from "@clots/contracts";
import { cn } from "cn";
import { ArrowLeftRightIcon, PlusIcon, RefreshCwIcon, XIcon } from "lucide-react";
import { useState, type FormEvent } from "react";

import { servers, useStore } from "@/client.ts";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import {
  ClotGroup,
  CreateDialogForm,
  CreateDialogHero,
  CreateDialogName,
} from "./CreateDialog.tsx";
import { Dialog, DialogFooter } from "./Dialog.tsx";

/** A line under a list: an error of the last action, or a note. */
type Line = { readonly kind: "error" | "note"; readonly text: string } | null;

/** The label row of a section, as the Skills pane has it. */
const SECTION_LABEL = "px-1 text-[0.8125rem] text-muted-foreground";

/** Names a server of this app. It reads the list as it is now, so a server that was just added has its name. */
const nameOf = (key: string) => servers.list.get().find((each) => each.key === key)?.name ?? key;

/** Gives the line after links that were made when a server was added: the first failure, or none. */
const linkFailuresLine = (
  key: string,
  failures: ReadonlyArray<{ readonly toKey: string; readonly failure: LinkFailure }>,
): Line => {
  const [first] = failures;

  return first === undefined
    ? null
    : { kind: "error", text: linkFailureText(first.failure, key, first.toKey, nameOf) };
};

/** Shows a server's state after its name. A connected server shows none. */
function ServerState({ server }: { server: AppServer }) {
  if (server.state === "offline") {
    return <span className="text-muted-foreground">offline</span>;
  }

  if (server.state === "cannot_connect") {
    return <span className="text-destructive">cannot connect</span>;
  }

  if (server.state === "connected") {
    return null;
  }

  return (
    // The text fades in after a moment, so a fast connection shows no state at all.
    <span className="animate-in fade-in text-muted-foreground [animation-delay:400ms] [animation-fill-mode:backwards] motion-reduce:animate-none">
      {server.state === "connecting" ? "connecting…" : "reconnecting…"}
    </span>
  );
}

/**
 * One server of this app. Removing it only hides it on this device. In `remoteOnly` mode, the page's
 * own server can go too: the Clots app forgets it and asks again where the bots run.
 */
function ServerRow({ server, remoteOnly }: { server: AppServer; remoteOnly: boolean }) {
  // An added server that stays away waits minutes between tries, so the operator can ask for one now. The page's own server tries every few seconds.
  const canRetry =
    !server.primary && (server.state === "offline" || server.state === "cannot_connect");

  return (
    <div className="flex h-9 items-center gap-0.5 rounded-xl bg-muted/60 pr-1 pl-2.5">
      <span className="flex min-w-0 flex-1 items-center gap-1.5 text-[0.8125rem]">
        <span className="shrink-0" title={server.key}>
          {server.name}
        </span>
        {/* The address gives way first when the row is narrow. A server without remote access has none. */}
        {server.url !== undefined && (
          <span className="min-w-0 truncate text-muted-foreground">
            {server.url.replace(/^https?:\/\//, "")}
          </span>
        )}
        <span className="shrink-0">
          <ServerState server={server} />
        </span>
      </span>
      {canRetry && (
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Retry now"
          title="Retry now"
          onClick={() => servers.wake()}
        >
          <RefreshCwIcon className="text-muted-foreground" />
        </Button>
      )}
      {(!server.primary || remoteOnly) && (
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Remove from this device"
          title="Remove from this device"
          onClick={() =>
            server.primary ? void window.clotsApp?.forgetServer?.() : servers.hide(server.key)
          }
        >
          <XIcon className="text-muted-foreground" />
        </Button>
      )}
    </div>
  );
}

/** Checks whether a pair's server is a server of this app, and not one that only the other server knows. */
const isAppServer = (server: ServerPair["b"]): server is AppServer => "key" in server;

/**
 * Two servers and a switch that links them, so their bots can work together. `linking` is true while
 * an add links the pair, and the switch then shows the link in progress, as after a click.
 */
function PairRow({
  pair,
  linking,
  onLine,
}: {
  pair: ServerPair;
  linking: boolean;
  onLine: (line: Line) => void;
}) {
  const { a, b, linkedBy } = pair;
  const linked = linkedBy !== null;
  const [wanted, setWanted] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);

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
      servers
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
    servers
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
    <div className="flex h-9 items-center gap-1.5 rounded-xl bg-muted/60 px-2.5">
      <span className="mr-auto flex min-w-0 items-center gap-1.5 text-[0.8125rem]">
        <span className="truncate">{a.name}</span>
        <ArrowLeftRightIcon className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="truncate">{b.name}</span>
        {awayText !== null && <span className="truncate text-muted-foreground">{awayText}</span>}
      </span>
      <Switch
        aria-label={`Bots of ${a.name} and ${b.name} work together`}
        checked={wanted ?? (inProgress || linked)}
        disabled={busy || inProgress || away !== undefined}
        onCheckedChange={change}
      />
    </div>
  );
}

/** Lists the bots that share a name in one group across servers, which a bot cannot tell apart by name. */
const sharedNameNote = (list: ReadonlyArray<AppServer>) => {
  const bots = servers.bots.get();
  for (const [index, bot] of bots.entries()) {
    const twin = bots
      .slice(index + 1)
      .find(
        (other) =>
          other.name === bot.name &&
          other.projectId === bot.projectId &&
          servers.serverOfBot(other.id)?.key !== servers.serverOfBot(bot.id)?.key,
      );

    if (twin !== undefined) {
      const names = [bot, twin].map(
        (each) => list.find((server) => server.key === servers.serverOfBot(each.id)?.key)?.name,
      );

      return `${names[0]} and ${names[1]} both have a bot named ${bot.name}.`;
    }
  }

  return null;
};

/** Shows an error or a note under a list. */
function LineText({ line }: { line: Line }) {
  if (line === null) {
    return null;
  }

  return (
    <p
      role={line.kind === "error" ? "alert" : undefined}
      className={cn(
        "mt-0.5 px-1 text-[12.5px]",
        line.kind === "error" ? "text-destructive" : "text-muted-foreground",
      )}
    >
      {line.text}
    </p>
  );
}

/**
 * The dialog that adds a server to this app, in the look of New project, and whether its bots work
 * with the other bots at once. This app always has a server, so the choice always shows.
 */
function AddServerDialog({
  open,
  onOpenChange,
  initialAddress,
  onLink,
  onSuggestions,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** An address to show in the field, from onboarding. */
  initialAddress?: string;
  /** Links the added server with the other servers. */
  onLink: (key: string) => void;
  onSuggestions: (links: ReadonlyArray<ServerLink>) => void;
}) {
  return (
    // A reduced motion keeps the fade of the dialog, without its zoom.
    <Dialog
      title="Connect a server"
      open={open}
      onOpenChange={onOpenChange}
      className="sm:max-w-[480px] motion-reduce:data-open:zoom-in-100 motion-reduce:data-closed:zoom-out-100"
    >
      <AddServerForm
        {...(initialAddress === undefined ? {} : { initialAddress })}
        onAdded={(key, together, suggestions) => {
          onSuggestions(suggestions);
          onOpenChange(false);
          if (together) {
            onLink(key);
          }
        }}
      />
    </Dialog>
  );
}

/** Holds the fields of the dialog. It mounts with the dialog, so each open starts fresh. */
function AddServerForm({
  initialAddress = "",
  onAdded,
}: {
  initialAddress?: string;
  onAdded: (key: string, together: boolean, suggestions: ReadonlyArray<ServerLink>) => void;
}) {
  const [address, setAddress] = useState(initialAddress);
  const [together, setTogether] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const connect = (event: FormEvent) => {
    event.preventDefault();
    setConnecting(true);
    setFailure(null);

    // A bare host gets https://, as the server list stores it.
    const key = normalizeServerUrl(address);
    servers
      .add(address)
      .then((suggestions) => onAdded(key, together, suggestions))
      .catch((reason: AddServerFailure) =>
        setFailure(
          reason === "unreachable"
            ? `Could not reach ${key.replace(/^[a-z]+:\/\//, "")}. Check that it runs and that this device is on your tailnet.`
            : addFailureText(reason, address),
        ),
      )
      .finally(() => setConnecting(false));
  };

  return (
    <CreateDialogForm onSubmit={connect}>
      <CreateDialogHero>
        <ClotGroup colors={["red", "pink", "blue"]} />
      </CreateDialogHero>

      <CreateDialogName
        value={address}
        onChange={(event) => {
          setAddress(event.target.value);
          setFailure(null);
        }}
        aria-label="Server address"
        aria-invalid={failure !== null}
        disabled={connecting}
        spellCheck={false}
        placeholder="clots.your-tailnet.ts.net"
      />

      {/* A failure takes the place of the hint, and a change of the address brings the hint back. */}
      <div className="mt-[7px]">
        {failure === null ? (
          <p className="px-1 text-center text-[12.5px] text-muted-foreground">
            Find it in Preferences on the computer that runs clots.
          </p>
        ) : (
          <p role="alert" className="px-1 text-center text-[12.5px] text-destructive">
            {failure}
          </p>
        )}
      </div>

      <DialogFooter
        submitLabel={
          <>
            {connecting && <Spinner />}
            Connect
          </>
        }
        disabled={connecting || address.trim() === ""}
      >
        <label className="flex h-8 items-center gap-2 text-[12.5px] text-muted-foreground sm:mr-auto">
          <Checkbox checked={together} onCheckedChange={setTogether} />
          Let its bots work with your other bots
        </label>
      </DialogFooter>
    </CreateDialogForm>
  );
}

/** The servers of this app, and the pairs of servers whose bots work together. */
export function ServersSetting({
  open,
  addOpen,
  remoteOnly,
  addressToRetry,
}: {
  open: boolean;
  addOpen: boolean;
  /** The Clots app shows a server of another machine only, so the page's own server can be removed. */
  remoteOnly: boolean;
  addressToRetry?: string;
}) {
  const list = useStore(servers.list, open);
  useStore(servers.bots, open);
  const [adding, setAdding] = useState(addOpen);
  const [addLine, setAddLine] = useState<Line>(null);
  const [pairLine, setPairLine] = useState<Line>(null);
  const [suggestions, setSuggestions] = useState<ReadonlyArray<ServerLink>>([]);
  const [linkingKey, setLinkingKey] = useState<string | null>(null);
  const note = list.length > 1 ? sharedNameNote(list) : null;
  const pairsLine: Line = pairLine ?? (note === null ? null : { kind: "note", text: note });

  /** Links an added server with the other servers. Its pairs show the link in progress until it ends. */
  const linkWithOthers = async (key: string) => {
    setLinkingKey(key);
    const failures = await servers.linkWithOthers(key);
    setLinkingKey(null);
    setPairLine(linkFailuresLine(key, failures));
  };

  /** Adds a suggested server as the paste row adds one, with its bots working together. */
  const addSuggested = (link: ServerLink) => {
    setSuggestions((current) => current.filter((each) => each.url !== link.url));
    servers
      .add(link.url)
      .then(() => linkWithOthers(link.url))
      .catch(() => setAddLine({ kind: "error", text: "clots did not answer at this address." }));
  };

  return (
    <>
      <div className="flex flex-col gap-1 not-first:mt-6">
        <div className="flex h-7 items-center justify-between">
          <span className={SECTION_LABEL}>Servers</span>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Add server"
            onClick={() => setAdding(true)}
          >
            <PlusIcon className="text-muted-foreground" />
          </Button>
        </div>
        {list.map((server) => (
          <ServerRow key={server.key} server={server} remoteOnly={remoteOnly} />
        ))}
        <AddServerDialog
          open={adding}
          onOpenChange={setAdding}
          {...(addressToRetry === undefined ? {} : { initialAddress: addressToRetry })}
          onLink={(key) => void linkWithOthers(key)}
          onSuggestions={setSuggestions}
        />
        {suggestions.map((link) => {
          const name = link.name ?? new URL(link.url).hostname;

          return (
            <div key={link.url} className="flex items-center gap-3 pl-1">
              <span className="mr-auto text-[12.5px] text-muted-foreground">
                {list.at(-1)?.name} is linked to {name}. Add it as well?
              </span>
              <Button variant="secondary" size="sm" onClick={() => addSuggested(link)}>
                Add {name}
              </Button>
            </div>
          );
        })}
        <LineText line={addLine} />
      </div>
      {list.length > 1 && (
        <div className="mt-6 flex flex-col gap-1">
          <div className="flex h-7 items-center">
            <span className={SECTION_LABEL}>Bots work together</span>
          </div>
          {serverPairs(list).map((pair) => (
            <PairRow
              key={`${pair.a.key} ${pair.b.url ?? ""}${isAppServer(pair.b) ? pair.b.key : ""}`}
              pair={pair}
              linking={[pair.a, pair.b].some(
                (server) => isAppServer(server) && server.key === linkingKey,
              )}
              onLine={setPairLine}
            />
          ))}
          <LineText line={pairsLine} />
        </div>
      )}
    </>
  );
}
