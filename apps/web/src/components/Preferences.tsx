import { normalizeServerUrl, type RemoteAccess } from "@clots/contracts";
import { cn } from "cn";
import {
  CheckIcon,
  CopyIcon,
  ExternalLinkIcon,
  FolderIcon,
  PlusIcon,
  QrCodeIcon,
  ServerIcon,
  SlidersHorizontalIcon,
  type LucideIcon,
} from "lucide-react";
import { useId, useState } from "react";
import { encode } from "uqr";

import { client, useStore } from "@/client.ts";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { useCopy } from "@/hooks/use-copy";
import { useMountEffect } from "@/hooks/use-mount-effect";
import { notificationsWanted, setNotificationsWanted } from "@/lib/notification-setting.ts";
import {
  preferencesPlace,
  showPreferencesPage,
  type PreferencesPageName,
} from "@/lib/preferences-page.ts";
import { Collapse } from "./Collapse.tsx";
import { Dialog, DialogHeader, DialogTitle, THIN_SCROLLBAR } from "./Dialog.tsx";
import { ProjectsPage } from "./ProjectFolders.tsx";
import { ServersSetting } from "./ServersSetting.tsx";

/** The Tailscale page where the operator enables MagicDNS and HTTPS certificates for the tailnet. */
const HTTPS_SETTINGS_URL = "https://login.tailscale.com/admin/dns";

/** The Tailscale page where an admin approves a new device on the tailnet. */
const MACHINES_SETTINGS_URL = "https://login.tailscale.com/admin/machines";

/** A button that sends the operator to a Tailscale page in the browser. */
interface StepAction {
  readonly label: string;
  readonly link: string;
}

/** What the operator does next in one state: the text, a button to a Tailscale page, or the address of the server. */
interface Step {
  /** The ready state has none: the address row explains itself. */
  readonly text?: string;
  readonly action?: StepAction;
  readonly address?: string;
}

/** Tells the operator's next step. A state without an action or an address shows a spinner. */
const stepOf = (access: RemoteAccess | null): Step => {
  if (access?.state === "ready" && access.url !== undefined) {
    return { address: access.url };
  }

  if (access?.state === "needs_login" && access.needsApproval === true) {
    return {
      text: "Approve this device in your Tailscale admin console.",
      action: { label: "Open Tailscale", link: MACHINES_SETTINGS_URL },
    };
  }

  if (access?.state === "needs_login" && access.authUrl !== undefined) {
    return {
      text: "Sign in to Tailscale to add clots to your tailnet.",
      action: { label: "Sign in", link: access.authUrl },
    };
  }

  if (access?.state === "needs_https") {
    return {
      text:
        access.needsMagicDns === true
          ? "Turn on MagicDNS and HTTPS certificates for your tailnet."
          : "Turn on HTTPS certificates for your tailnet.",
      action: { label: "Turn on HTTPS", link: HTTPS_SETTINGS_URL },
    };
  }

  if (access?.state === "starting" && access.provisioningHttps === true) {
    return { text: "Setting up HTTPS certificate…" };
  }

  return { text: "Starting Tailscale…" };
};

/** Draws a link as a QR code. The code is black on white in both themes, so a camera reads it. */
function QrCode({ link }: { link: string }) {
  const { data, size } = encode(link, { border: 2 });
  const modules = data
    .flatMap((row, y) => row.map((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : "")))
    .join("");

  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      shapeRendering="crispEdges"
      role="img"
      aria-label="QR code of the link"
      className="size-full rounded-lg bg-white"
    >
      <path d={modules} fill="#000" />
    </svg>
  );
}

/** Shows a link with buttons that show its QR code, copy it and open it. */
function LinkRow({
  link,
  qrOpen,
  qrId,
  onToggleQr,
}: {
  link: string;
  qrOpen: boolean;
  /** The id of the area that holds the QR code. */
  qrId: string;
  onToggleQr: () => void;
}) {
  const { copied, copy } = useCopy();

  return (
    <div className="flex h-9 items-center gap-0.5 rounded-xl bg-muted/60 pr-1 pl-2.5">
      <span className="mr-auto truncate text-[0.8125rem]">{link.replace(/^https:\/\//, "")}</span>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="QR code"
        aria-expanded={qrOpen}
        aria-controls={qrId}
        onClick={onToggleQr}
      >
        <QrCodeIcon />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Copy the link"
        onClick={() => void copy(link)}
      >
        {copied ? <CheckIcon /> : <CopyIcon />}
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Open the link"
        nativeButton={false}
        render={<a href={link} target="_blank" rel="noreferrer" />}
      >
        <ExternalLinkIcon />
      </Button>
    </div>
  );
}

/**
 * Shows the part below the switch: the next step, a button to Tailscale until clots is on the
 * tailnet, and then the address. The QR code of the address shows only on request, and the sign-in
 * is a button, so the only code to scan is the one that opens clots.
 */
function RemoteAccessStep({ access }: { access: RemoteAccess | null }) {
  const step = stepOf(access);
  const qrId = useId();
  const [qrOpen, setQrOpen] = useState(false);
  const [shownAddress, setShownAddress] = useState(step.address);

  // The last address stays in place while it collapses, so it does not vanish at once.
  if (step.address !== undefined && step.address !== shownAddress) {
    setShownAddress(step.address);
  }

  // The QR code closes when clots leaves the tailnet, so it does not open by itself when clots is back.
  if (step.address === undefined && qrOpen) {
    setQrOpen(false);
  }

  const starting = step.action === undefined && step.address === undefined;

  return (
    <div className="flex flex-col pt-4">
      {step.text !== undefined && (
        <div className="flex items-center justify-between gap-3">
          <p className="flex items-center gap-2 text-[0.8125rem] text-muted-foreground">
            {starting && <Spinner className="size-3.5" />}
            {step.text}
          </p>
          {step.action !== undefined && (
            <Button
              variant="secondary"
              size="sm"
              className="shrink-0"
              nativeButton={false}
              render={<a href={step.action.link} target="_blank" rel="noreferrer" />}
            >
              {step.action.label}
            </Button>
          )}
        </div>
      )}
      <Collapse open={step.address !== undefined}>
        {/* Without a text above it, the address row starts at the top of the step. */}
        <div className={step.text === undefined ? "" : "pt-3"}>
          <LinkRow
            link={shownAddress ?? ""}
            qrOpen={qrOpen}
            qrId={qrId}
            onToggleQr={() => setQrOpen(!qrOpen)}
          />
        </div>
      </Collapse>
      <Collapse open={step.address !== undefined && qrOpen}>
        <div id={qrId} className="pt-3">
          <div className="mx-auto size-44">
            {shownAddress !== undefined && <QrCode link={shownAddress} />}
          </div>
        </div>
      </Collapse>
    </div>
  );
}

/** Turns the system notifications of this device on or off. */
function NotificationSetting() {
  const [wanted, setShownWanted] = useState(notificationsWanted);
  const [blocked, setBlocked] = useState(false);

  // The operator can allow the notifications in System Settings and come back, so the row checks again on focus.
  useMountEffect(() => {
    const check = window.clotsApp?.notificationsBlocked;
    if (check === undefined) {
      return;
    }

    const readBlocked = () => void check().then(setBlocked);
    readBlocked();
    window.addEventListener("focus", readBlocked);

    return () => window.removeEventListener("focus", readBlocked);
  });

  return (
    <div className="flex min-h-9 items-center justify-between gap-3">
      <span className="flex flex-col">
        <span>Notifications</span>
        <span className="text-xs text-muted-foreground">
          {wanted && blocked ? (
            <>
              Blocked by macOS.{" "}
              <button
                type="button"
                onClick={() => void window.clotsApp?.openNotificationSettings?.()}
                className="underline decoration-muted-foreground/50 underline-offset-2 outline-none hover:text-foreground focus-visible:text-foreground"
              >
                Open settings
              </button>
            </>
          ) : (
            "Show a notification when a bot needs you."
          )}
        </span>
      </span>
      <Switch
        aria-label="Notifications"
        checked={wanted}
        onCheckedChange={(next) => {
          setNotificationsWanted(next);
          setShownWanted(next);
        }}
      />
    </div>
  );
}

/** Puts the server on the operator's tailnet, so other devices can connect. It shows the Tailscale login when the server needs one, then the address of the server. */
function RemoteAccessSetting({ open }: { open: boolean }) {
  const access = useStore(client.remoteAccess, open);
  const [changeFailed, setChangeFailed] = useState(false);
  const enabled = access !== null && access.state !== "unavailable" && access.state !== "off";

  // A device that came in over the tailnet would cut its own connection, and could not turn it on again.
  const viaTailnet =
    access?.url !== undefined &&
    normalizeServerUrl(window.location.origin) === normalizeServerUrl(access.url);

  let remoteAccessNote = "Open clots from your other devices.";
  if (access?.state === "unavailable") {
    remoteAccessNote = "This build of clots has no Tailscale sidecar.";
  } else if (viaTailnet) {
    remoteAccessNote = "Turn it off on the machine that runs clots.";
  } else if (changeFailed) {
    remoteAccessNote = "clots did not answer. Try again.";
  }

  const change = (enabled: boolean) => {
    setChangeFailed(false);
    client.setRemoteAccess(enabled).catch(() => setChangeFailed(true));
  };

  return (
    <>
      <div className="flex min-h-9 items-center justify-between gap-3 not-first:mt-4">
        <span className="flex flex-col">
          <span>Expose over Tailscale</span>
          {/* A status line replaces the description, so a row never has more than one line below its label. */}
          <span
            role={changeFailed ? "alert" : undefined}
            className={cn("text-xs text-muted-foreground", changeFailed && "text-destructive")}
          >
            {remoteAccessNote}
          </span>
        </span>
        <Switch
          aria-label="Expose over Tailscale"
          checked={enabled}
          disabled={access === null || access.state === "unavailable" || viaTailnet}
          onCheckedChange={change}
        />
      </div>
      <Collapse open={enabled}>
        <RemoteAccessStep access={access} />
      </Collapse>
    </>
  );
}

/** Offers a server on this machine to an app that shows a server of another machine only. */
function RunOnThisMachineSetting({ onRun }: { onRun: () => void }) {
  return (
    <div className="flex min-h-9 items-center justify-between gap-3 not-first:mt-4">
      <span className="flex flex-col">
        <span>Run bots on this device</span>
        <span className="text-xs text-muted-foreground">
          Needs Claude Code. Your servers stay in the list.
        </span>
      </span>
      <Button variant="secondary" size="sm" onClick={onRun}>
        Set up
      </Button>
    </div>
  );
}

/** The pages of the Preferences sidebar, in its order. */
const PAGES: ReadonlyArray<{ name: PreferencesPageName; label: string; icon: LucideIcon }> = [
  { name: "general", label: "General", icon: SlidersHorizontalIcon },
  { name: "servers", label: "Servers", icon: ServerIcon },
  { name: "projects", label: "Projects", icon: FolderIcon },
];

/**
 * Shows the settings of this app in pages: General, with how the server on this machine is
 * reached when the app runs one, the servers that this app shows, and the folders of the projects.
 */
export function PreferencesDialog({
  open,
  onOpenChange,
  serverMode,
  onRunOnThisMachine,
  addServerOpen,
  addressToRetry,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Where the Clots app runs the bots: `local` with its own server, `remote` with a server of another machine only. A browser has none. */
  serverMode: "local" | "remote" | undefined;
  onRunOnThisMachine: () => void;
  /** Opens the paste row of Servers, as Server → Add Server… does. */
  addServerOpen?: boolean;
  /** The address of onboarding's server when adding it failed, which the paste row shows. */
  addressToRetry?: string;
}) {
  const place = useStore(preferencesPlace);
  const { groupId } = place;

  // A browser tab has none of the General rows, so it has no General page and opens on Servers.
  const hasGeneral = window.clotsApp !== undefined || serverMode !== undefined;
  const pages = hasGeneral ? PAGES : PAGES.filter((each) => each.name !== "general");
  const page = place.page === "general" && !hasGeneral ? "servers" : place.page;
  const [adding, setAdding] = useState(addServerOpen === true);
  const [addRequest, setAddRequest] = useState(addServerOpen === true);

  // Server → Add Server… opens the paste row also while Preferences is open.
  if ((addServerOpen === true) !== addRequest) {
    setAddRequest(addServerOpen === true);
    if (addServerOpen === true) {
      setAdding(true);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      className="h-[500px] overflow-hidden p-0 sm:max-w-[720px]"
    >
      <div className="flex min-h-0 flex-1">
        <nav
          aria-label="Preferences"
          className="flex w-[180px] shrink-0 flex-col gap-0.5 bg-sidebar p-3 pt-13"
        >
          {pages.map(({ name, label, icon: Icon }) => (
            <Button
              key={name}
              variant="ghost"
              aria-current={page === name ? "page" : undefined}
              onClick={() => showPreferencesPage(name)}
              className={cn(
                "flex h-8 items-center justify-start gap-2 rounded-[10px] px-2.5 text-sm font-normal hover:bg-sidebar-accent/60",
                page === name && "bg-sidebar-accent hover:bg-sidebar-accent",
              )}
            >
              <Icon
                className={cn("size-4 text-muted-foreground", page === name && "text-foreground")}
              />
              {label}
            </Button>
          ))}
        </nav>
        <div className={`min-w-0 flex-1 overflow-y-auto px-6 py-5 ${THIN_SCROLLBAR}`}>
          {page === "general" && (
            <>
              <DialogHeader>
                <DialogTitle className="mr-auto text-[15px] font-semibold">Preferences</DialogTitle>
              </DialogHeader>
              <div className="mt-4">
                {/* Only the Clots app shows notifications. A browser tab has no switch. */}
                {window.clotsApp !== undefined && <NotificationSetting />}
                {serverMode === "local" && <RemoteAccessSetting open={open} />}
                {serverMode === "remote" && <RunOnThisMachineSetting onRun={onRunOnThisMachine} />}
              </div>
            </>
          )}
          {page === "servers" && (
            <>
              <DialogHeader>
                <DialogTitle className="mr-auto text-[15px] font-semibold">Servers</DialogTitle>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Add server"
                  onClick={() => setAdding(true)}
                >
                  <PlusIcon className="text-muted-foreground" />
                </Button>
              </DialogHeader>
              <div className="mt-4">
                <ServersSetting
                  key={addServerOpen === true ? "add" : "list"}
                  open={open}
                  adding={adding}
                  onAddingChange={setAdding}
                  remoteOnly={serverMode === "remote"}
                  {...(addressToRetry === undefined ? {} : { addressToRetry })}
                />
              </div>
            </>
          )}
          {page === "projects" && <ProjectsPage open={open} groupId={groupId} />}
        </div>
      </div>
    </Dialog>
  );
}
