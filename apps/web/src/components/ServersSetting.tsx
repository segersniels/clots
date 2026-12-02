import {
  linkFailureText,
  serverPairs,
  type AddServerFailure,
  type AppServer,
  type LinkFailure,
  type ServerPair,
} from "@clots/client-runtime";
import { normalizeServerUrl, type ServerLink } from "@clots/contracts";
import { cn } from "cn";
import { ArrowLeftRightIcon, PlusIcon, XIcon } from "lucide-react";
import { useState } from "react";

import { servers, useStore } from "@/client.ts";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { Collapse } from "./Collapse.tsx";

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

/** One server of this app. Removing it only hides it on this device. */
function ServerRow({ server }: { server: AppServer }) {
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
      {!server.primary && (
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Remove from this device"
          title="Remove from this device"
          onClick={() => servers.hide(server.key)}
        >
          <XIcon className="text-muted-foreground" />
        </Button>
      )}
    </div>
  );
}

/** Checks whether a pair's server is a server of this app, and not one that only the other server knows. */
const isAppServer = (server: ServerPair["b"]): server is AppServer => "key" in server;

/** Two servers and a switch that links them, so their bots can work together. */
function PairRow({ pair, onLine }: { pair: ServerPair; onLine: (line: Line) => void }) {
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
        checked={wanted ?? linked}
        disabled={busy || away !== undefined}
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

/** The paste row that adds a server to this app, and whether its bots work with the other bots at once. */
function AddServerRow({
  initialAddress,
  onDone,
  onLine,
  onLinkLine,
  onSuggestions,
}: {
  /** An address to show in the field, from onboarding. */
  initialAddress?: string;
  onDone: () => void;
  onLine: (line: Line) => void;
  onLinkLine: (line: Line) => void;
  onSuggestions: (links: ReadonlyArray<ServerLink>) => void;
}) {
  const [address, setAddress] = useState(initialAddress ?? "");
  const [adding, setAdding] = useState(false);
  const [together, setTogether] = useState(true);

  const add = () => {
    const target = address;
    setAdding(true);
    onLine(null);
    servers
      .add(target)
      .then(async (suggestions) => {
        onSuggestions(suggestions);
        setAddress("");
        onDone();
        if (together) {
          const key = normalizeServerUrl(target);
          onLinkLine(linkFailuresLine(key, await servers.linkWithOthers(key)));
        }
      })
      .catch((failure: AddServerFailure) =>
        onLine({
          kind: "error",
          text:
            failure === "outdated"
              ? `Update ${target.trim()} first. It is older than this app.`
              : "clots did not answer at this address.",
        }),
      )
      .finally(() => setAdding(false));
  };

  return (
    // A click on the checkbox moves the focus inside the row, so only a focus that leaves the row closes it.
    <div
      onBlur={(event) =>
        !event.currentTarget.contains(event.relatedTarget) && address === "" && onDone()
      }
    >
      <form
        className="flex h-9 items-center gap-1 rounded-xl bg-muted pr-1 pl-2.5 ring-1 ring-ring/40"
        onSubmit={(event) => {
          event.preventDefault();
          add();
        }}
      >
        <Input
          autoFocus
          value={address}
          onChange={(event) => setAddress(event.target.value)}
          onKeyDown={(event) => event.key === "Escape" && address === "" && onDone()}
          placeholder="Paste the address of another clots"
          aria-label="Server address"
          className="h-8 border-0 bg-transparent px-0 shadow-none focus-visible:ring-0 dark:bg-transparent"
        />
        <Button type="submit" size="sm" disabled={address.trim() === "" || adding}>
          {adding ? <Spinner /> : "Add"}
        </Button>
      </form>
      <label className="mt-1 flex h-7 items-center gap-2 px-1 text-[12.5px] text-muted-foreground">
        <Checkbox checked={together} onCheckedChange={setTogether} />
        Let its bots work with your other bots
      </label>
    </div>
  );
}

/** The servers of this app, and the pairs of servers whose bots work together. */
export function ServersSetting({
  open,
  addOpen,
  addressToRetry,
}: {
  open: boolean;
  addOpen: boolean;
  addressToRetry?: string;
}) {
  const list = useStore(servers.list, open);
  useStore(servers.bots, open);
  const [adding, setAdding] = useState(addOpen);
  const [addLine, setAddLine] = useState<Line>(null);
  const [pairLine, setPairLine] = useState<Line>(null);
  const [suggestions, setSuggestions] = useState<ReadonlyArray<ServerLink>>([]);
  const note = list.length > 1 ? sharedNameNote(list) : null;
  const pairsLine: Line = pairLine ?? (note === null ? null : { kind: "note", text: note });

  /** Adds a suggested server as the paste row adds one, with its bots working together. */
  const addSuggested = (link: ServerLink) => {
    setSuggestions((current) => current.filter((each) => each.url !== link.url));
    servers
      .add(link.url)
      .then(async () =>
        setPairLine(linkFailuresLine(link.url, await servers.linkWithOthers(link.url))),
      )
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
          <ServerRow key={server.key} server={server} />
        ))}
        <Collapse open={adding}>
          {adding && (
            <AddServerRow
              {...(addressToRetry === undefined ? {} : { initialAddress: addressToRetry })}
              onDone={() => setAdding(false)}
              onLine={setAddLine}
              onLinkLine={setPairLine}
              onSuggestions={setSuggestions}
            />
          )}
        </Collapse>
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
              onLine={setPairLine}
            />
          ))}
          <LineText line={pairsLine} />
        </div>
      )}
    </>
  );
}
