import { describeProjectDelete, type AppServer, type ProjectGroup } from "@clots/client-runtime";
import {
  CheckCheckIcon,
  CheckIcon,
  FolderXIcon,
  PencilIcon,
  UserRoundPlusIcon,
} from "lucide-react";
import { useRef, useState, type ReactNode, type RefObject } from "react";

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
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";

import { Button } from "@/components/ui/button";

import { client, servers, useStore } from "../client.ts";
import { unreadInProject } from "../lib/mark-read.ts";
import { NewBotDialog } from "./CreateDialog.tsx";

/** Keeps the item icons quieter than the labels, as in the other menus. */
const ICON = "text-muted-foreground";

/** The delete choice that removes a group from every server that has it. */
const ALL = "all";

/** Gives a server's name for a sentence: "this device" in lowercase in the middle of a sentence. */
const nameOf = (list: ReadonlyArray<AppServer>, key: string, inSentence = true) => {
  const name = list.find((server) => server.key === key)?.name ?? key;

  return inSentence && name === "This device" ? "this device" : name;
};

/** Joins names as a sentence does: "a", "a and b", "a, b and c". */
const joinNames = (names: ReadonlyArray<string>) =>
  names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

/**
 * Renames a group on its servers, after a confirm when that is not plain: a server of the group is
 * offline, so its project keeps the old name, or the new name merges it with a project on a linked server.
 */
export function useProjectRename(project: ProjectGroup) {
  const list = useStore(servers.list);
  const [pending, setPending] = useState<{ kind: "offline" | "merge"; name: string } | null>(null);
  const memberServers = [...new Set(project.members.map((member) => member.server))];
  const offline = memberServers.filter(
    (key) => list.find((server) => server.key === key)?.state !== "connected",
  );
  const online = memberServers.filter((key) => !offline.includes(key));

  const rename = (name: string) => {
    if (name === project.name) {
      return;
    }

    if (offline.length > 0) {
      return setPending({ kind: "offline", name });
    }

    if (servers.mergesWith(project.id, name).length > 0) {
      return setPending({ kind: "merge", name });
    }

    void client.renameProject(project.id, name);
  };

  const confirm = () => {
    if (pending !== null) {
      void client.renameProject(project.id, pending.name);
    }

    setPending(null);
  };

  let title = "";
  let description = "";
  if (pending?.kind === "offline") {
    const onlineNames = joinNames(online.map((key) => nameOf(list, key)));
    title = `Rename ${project.name} on ${onlineNames} only?`;
    description = `${joinNames(offline.map((key) => nameOf(list, key, false)))} is offline. Its ${project.name} keeps the old name until you rename it there.`;
  } else if (pending?.kind === "merge") {
    const joining = servers.mergesWith(project.id, pending.name).map((member) => member.server);
    const linked = joinNames(
      [...new Set([...joining, ...memberServers])].map((key) => nameOf(list, key, false)),
    );
    title = `Rename ${project.name} to ${pending.name}?`;
    description = `${linked} are linked, so this project merges with ${pending.name} on ${joinNames([...new Set(joining)].map((key) => nameOf(list, key)))}. Each bot stays on its own server.`;
  }

  const dialog = (
    <AlertDialog open={pending !== null} onOpenChange={(open) => !open && setPending(null)}>
      <AlertDialogContent size="sm">
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={confirm}>Rename</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );

  return { rename, dialog };
}

/**
 * Opens the actions for one project on a right-click or a long press on `children`.
 * When the menu closes after "Rename", the focus goes to `renameField`.
 */
export function ProjectMenu({
  project,
  botCount,
  onRename,
  renameField,
  children,
}: {
  project: ProjectGroup;
  botCount: number;
  onRename: () => void;
  renameField: RefObject<HTMLInputElement | null>;
  children: ReactNode;
}) {
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const list = useStore(servers.list);
  const unread = unreadInProject(useStore(client.bots), project.id);
  const memberServers = [...new Set(project.members.map((member) => member.server))];
  // A group on several servers deletes from one server or from all; the first server of the app is picked.
  const [deleteFrom, setDeleteFrom] = useState<string | null>(null);
  const deleteTarget = deleteFrom ?? memberServers[0] ?? "";
  const [creatingBot, setCreatingBot] = useState(false);
  // The menu closes after the dialog opens, so it must leave the focus in the dialog's name field.
  const openingDialog = useRef(false);

  const createBot = () => {
    openingDialog.current = true;
    setCreatingBot(true);
  };

  /** Chooses where the focus goes when the menu closes: the rename field, the dialog, or back to the header. */
  const focusAfterMenu = () => {
    if (openingDialog.current) {
      openingDialog.current = false;

      return false;
    }

    return renameField.current ?? true;
  };

  const remove = () => {
    setConfirmingDelete(false);
    void client.deleteProject(project.id, deleteTarget === ALL ? undefined : [deleteTarget]);
  };

  return (
    <>
      <ContextMenu>
        <ContextMenuTrigger className="rounded-lg transition-colors duration-150 data-popup-open:bg-sidebar-accent/60">
          {children}
        </ContextMenuTrigger>

        <ContextMenuContent className="w-44" finalFocus={focusAfterMenu}>
          <ContextMenuItem onClick={createBot}>
            <UserRoundPlusIcon className={ICON} />
            New bot
          </ContextMenuItem>

          <ContextMenuItem onClick={onRename}>
            <PencilIcon className={ICON} />
            Rename
          </ContextMenuItem>

          {unread.length > 0 && (
            <ContextMenuItem
              onClick={() => unread.forEach((bot) => client.setBotUnread(bot.id, false))}
            >
              <CheckCheckIcon className={ICON} />
              Mark all as read
            </ContextMenuItem>
          )}

          <ContextMenuSeparator />

          <ContextMenuItem variant="destructive" onClick={() => setConfirmingDelete(true)}>
            <FolderXIcon />
            Delete
          </ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>

      <NewBotDialog open={creatingBot} onOpenChange={setCreatingBot} projectId={project.id} />

      <AlertDialog open={confirmingDelete} onOpenChange={setConfirmingDelete}>
        <AlertDialogContent size="sm">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {project.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              {memberServers.length > 1 && (
                <>
                  {project.name} is on {joinNames(memberServers.map((key) => nameOf(list, key)))}
                  .{" "}
                </>
              )}
              {describeProjectDelete(project, botCount)}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {memberServers.length > 1 && (
            <div role="radiogroup" aria-label="Delete from" className="flex flex-col gap-0.5">
              {[...memberServers, ALL].map((key) => (
                <Button
                  key={key}
                  role="radio"
                  aria-checked={deleteTarget === key}
                  variant="ghost"
                  className="justify-between"
                  onClick={() => setDeleteFrom(key)}
                >
                  {key === ALL ? "From all servers" : `From ${nameOf(list, key, true)}`}
                  {deleteTarget === key && <CheckIcon className={ICON} />}
                </Button>
              ))}
            </div>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={remove}>
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
