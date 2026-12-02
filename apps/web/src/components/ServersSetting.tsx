import {
  linkFailureText,
  type AddServerFailure,
  type AppServer,
  type LinkFailure,
} from "@clots/client-runtime";
import type { ServerLink } from "@clots/contracts";
import { cn } from "cn";
import { ChevronDownIcon, EyeOffIcon, Link2Icon, PlusIcon, XIcon } from "lucide-react";
import { useState, type ReactNode } from "react";

import { servers, useStore } from "@/client.ts";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Collapse } from "./Collapse.tsx";

/** The height of the caption above the links, and of each link row, which the connector lines up with. */
const CAPTION_HEIGHT = 22;
const LINK_ROW_HEIGHT = 32;

/** The line under the list: an error of the last action, or a note. */
type Line = { readonly kind: "error" | "note"; readonly text: string } | null;

/** Gives the name that this app shows for a linked server: its own name for a server of this app, else the name it reports. */
const linkName = (link: ServerLink, list: ReadonlyArray<AppServer>) =>
  list.find((server) => server.info?.url === link.url)?.name ??
  link.name ??
  new URL(link.url).hostname;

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

  // The text fades in after a moment, so a fast connection shows no state at all.
  return (
    <span className="animate-in fade-in text-muted-foreground [animation-delay:400ms] [animation-fill-mode:backwards] motion-reduce:animate-none">
      {server.state === "connecting" ? "connecting…" : "reconnecting…"}
    </span>
  );
}

/** Draws the elbow from the top of the tree to the middle of a row, as the clone connector of the sidebar does. */
function Elbow({ height, width }: { height: number; width: string }) {
  return (
    <span
      className={cn(
        "pointer-events-none absolute top-0 left-4 rounded-bl-lg border-b border-l border-muted-foreground",
        width,
      )}
      style={{ height }}
    />
  );
}

/** One server of this app: its state, and the servers whose bots its bots can talk with. */
function ServerCard({
  server,
  list,
  onLine,
}: {
  server: AppServer;
  list: ReadonlyArray<AppServer>;
  onLine: (line: Line) => void;
}) {
  const [open, setOpen] = useState(false);
  const [unlinking, setUnlinking] = useState<ServerLink | null>(null);
  const [linkingTo, setLinkingTo] = useState<string | null>(null);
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
    servers
      .link(server.key, toKey)
      .catch((failure: LinkFailure) =>
        onLine({ kind: "error", text: linkFailureText(failure, server.key, toKey, nameOf) }),
      )
      .finally(() => setLinkingTo(null));
  };

  const unlink = (target: ServerLink) => {
    onLine(null);
    servers
      .unlink(server.key, target.url)
      .then(({ bothSides }) => {
        if (!bothSides) {
          onLine({
            kind: "note",
            text: `${linkName(target, list)} did not answer. It still lists ${server.name} until you unlink it there.`,
          });
        }
      })
      .catch(() => onLine({ kind: "error", text: `${server.name} did not answer. Try again.` }));
  };

  const linkSelect = linkable.length > 0 && (
    <div
      className={cn("relative flex h-8 items-center", links.length > 0 ? "pl-[22px]" : "pl-0.5")}
    >
      {links.length > 0 && (
        <Elbow height={CAPTION_HEIGHT + links.length * LINK_ROW_HEIGHT + 16} width="w-1.5" />
      )}
      <Select
        value={null}
        disabled={linkingTo !== null}
        onValueChange={(key) => key !== null && link(key as string)}
      >
        <SelectTrigger
          size="sm"
          aria-label="Link with"
          className="gap-1.5 border-transparent bg-background/70 px-2 dark:bg-background/70"
        >
          {linkingTo === null ? (
            <>
              <Link2Icon className="size-3.5 text-muted-foreground" />
              <SelectValue placeholder="Link with…" />
            </>
          ) : (
            <>
              <Spinner className="size-3.5 text-muted-foreground" />
              <span className="text-muted-foreground">Linking with {nameOf(linkingTo)}…</span>
            </>
          )}
        </SelectTrigger>
        <SelectContent align="start">
          {linkable.map((other) => (
            <SelectItem key={other.key} value={other.key} disabled={other.state === "offline"}>
              {other.name}
              {other.state === "offline" && <span className="text-muted-foreground">offline</span>}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );

  return (
    <div className={cn("rounded-xl bg-muted/60", open && "pb-1.5")}>
      <div className="flex h-9 items-center gap-0.5 pr-1 pl-2.5">
        <span className="flex min-w-0 flex-1 items-center gap-1.5 text-[0.8125rem]">
          <span className="truncate" title={server.key}>
            {server.name}
          </span>
          <ServerState server={server} />
        </span>
        {!open && links.length > 0 && (
          <span className="mr-0.5 flex items-center gap-1 text-[12.5px] text-muted-foreground">
            <Link2Icon className="size-3.5" />
            {links.length}
          </span>
        )}
        <Button
          variant="ghost"
          size="icon-sm"
          aria-expanded={open}
          aria-label={open ? `Close ${server.name}` : `Open ${server.name}`}
          onClick={() => setOpen(!open)}
        >
          <ChevronDownIcon
            className={cn(
              "size-4 text-muted-foreground transition-[rotate] duration-200 ease-out motion-reduce:transition-none",
              open && "rotate-180",
            )}
          />
        </Button>
      </div>
      <Collapse open={open}>
        {links.length > 0 ? (
          <div className="relative pr-1">
            {links.map((each, index) => (
              <Elbow
                key={each.url}
                height={CAPTION_HEIGHT + index * LINK_ROW_HEIGHT + 16}
                width="w-2.5"
              />
            ))}
            <p className="h-[22px] pl-[30px] text-[12.5px] leading-[18px] text-muted-foreground">
              Its bots can talk with
            </p>
            {links.map((each) => (
              <div key={each.url} className="flex h-8 items-center gap-1.5 pl-[30px]">
                <Link2Icon className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="mr-auto flex min-w-0 items-center gap-1.5 text-[0.8125rem]">
                  <span className="truncate">{linkName(each, list)}</span>
                  {!each.online && <span className="text-muted-foreground">offline</span>}
                </span>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Unlink ${linkName(each, list)}`}
                  title={`Unlink ${linkName(each, list)}`}
                  onClick={() => setUnlinking(each)}
                >
                  <XIcon className="text-muted-foreground" />
                </Button>
              </div>
            ))}
            {linkSelect}
          </div>
        ) : (
          <>
            <p className="pl-2.5 text-[12.5px] leading-[18px] text-muted-foreground">
              Its bots cannot talk with other servers yet.
            </p>
            {linkSelect !== false && <div className="pl-2">{linkSelect}</div>}
          </>
        )}
        {!server.primary && (
          <div className="pt-1 pl-0.5">
            <Button
              variant="ghost"
              size="sm"
              className="text-muted-foreground"
              onClick={() => servers.hide(server.key)}
            >
              <EyeOffIcon />
              Remove from this device
            </Button>
          </div>
        )}
      </Collapse>
      <AlertDialog open={unlinking !== null} onOpenChange={(next) => !next && setUnlinking(null)}>
        <AlertDialogContent size="sm">
          <AlertDialogHeader>
            <AlertDialogTitle>
              Unlink {server.name} and {unlinking === null ? "" : linkName(unlinking, list)}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Their bots can no longer reach each other. Both stay in this app.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (unlinking !== null) {
                  unlink(unlinking);
                }

                setUnlinking(null);
              }}
            >
              Unlink
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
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

/** The paste row that adds a server to this app. Adding never links. */
function AddServerRow({
  initialAddress,
  onDone,
  onLine,
  onSuggestions,
}: {
  /** An address to show in the field, from onboarding. */
  initialAddress?: string;
  onDone: () => void;
  onLine: (line: Line) => void;
  onSuggestions: (links: ReadonlyArray<ServerLink>) => void;
}) {
  const [address, setAddress] = useState(initialAddress ?? "");
  const [adding, setAdding] = useState(false);

  const add = (target = address) => {
    setAdding(true);
    onLine(null);
    servers
      .add(target)
      .then((suggestions) => {
        onSuggestions(suggestions);
        setAddress("");
        onDone();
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
        onBlur={() => address === "" && onDone()}
        placeholder="Paste the address of another clots"
        aria-label="Server address"
        className="h-8 border-0 bg-transparent px-0 shadow-none focus-visible:ring-0 dark:bg-transparent"
      />
      <Button type="submit" size="sm" disabled={address.trim() === "" || adding}>
        {adding ? <Spinner /> : "Add"}
      </Button>
    </form>
  );
}

/** The servers of this app, with their links. Adding shows a server here only; linking lets their bots talk. */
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
  const [line, setLine] = useState<Line>(null);
  const [suggestions, setSuggestions] = useState<ReadonlyArray<ServerLink>>([]);
  const note = list.length > 1 ? sharedNameNote(list) : null;
  const shown: Line = line ?? (note === null ? null : { kind: "note", text: note });

  const addSuggested = (link: ServerLink) => {
    setSuggestions((current) => current.filter((each) => each.url !== link.url));
    servers
      .add(link.url)
      .catch(() => setLine({ kind: "error", text: "clots did not answer at this address." }));
  };

  let lineContent: ReactNode = null;
  if (suggestions.length > 0) {
    lineContent = suggestions.map((link) => {
      const via = list.at(-1)?.name;

      return (
        <div key={link.url} className="flex items-center gap-3 pl-1">
          <span className="mr-auto text-[12.5px] text-muted-foreground">
            {via} is linked to {link.name ?? new URL(link.url).hostname}. Add it as well?
          </span>
          <Button variant="secondary" size="sm" onClick={() => addSuggested(link)}>
            Add {link.name ?? new URL(link.url).hostname}
          </Button>
        </div>
      );
    });
  } else if (shown !== null) {
    lineContent = (
      <p
        role={shown.kind === "error" ? "alert" : undefined}
        className={cn(
          "px-1 text-[12.5px]",
          shown.kind === "error" ? "text-destructive" : "text-muted-foreground",
        )}
      >
        {shown.text}
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-1 not-first:mt-6">
      <div className="flex h-7 items-center justify-between">
        <span className="px-1 text-[0.8125rem] text-muted-foreground">Servers</span>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Add server"
          onClick={() => setAdding(true)}
        >
          <PlusIcon className="text-muted-foreground" />
        </Button>
      </div>
      <div className="flex flex-col gap-1">
        {list.map((server) => (
          <ServerCard key={server.key} server={server} list={list} onLine={setLine} />
        ))}
        <Collapse open={adding}>
          {adding && (
            <AddServerRow
              {...(addressToRetry === undefined ? {} : { initialAddress: addressToRetry })}
              onDone={() => setAdding(false)}
              onLine={setLine}
              onSuggestions={setSuggestions}
            />
          )}
        </Collapse>
      </div>
      {lineContent}
    </div>
  );
}
