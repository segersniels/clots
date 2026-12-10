import {
  describeMergeRename,
  describeOfflineRename,
  describeProjectDelete,
  joinNames,
  offlineProjectServers,
  projectServers,
  serverNameOf,
  unreadInProject,
  type ProjectGroup,
  type RenameConfirmation,
} from "@clots/client-runtime";
import {
  CheckCheckIcon,
  CheckIcon,
  FolderIcon,
  FolderXIcon,
  PencilIcon,
  UserRoundPlusIcon,
} from "lucide-react";
import { lazy, Suspense, useRef, useState, type ReactNode, type RefObject } from "react";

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
import { openPreferences } from "@/lib/preferences-page.ts";

import { client, servers, useStore } from "../client.ts";

/** Loaded on first open so bot creation UI stays out of initial sidebar load. */
const NewBotDialog = lazy(() =>
  import("./CreateDialog.tsx").then((module) => ({ default: module.NewBotDialog })),
);

/** Keeps the item icons quieter than the labels, as in the other menus. */
const ICON = "text-muted-foreground";

/** The delete choice that removes a group from every server that has it. */
const ALL = "all";

/**
 * Renames a group on its servers, after a confirm when that is not plain: a server of the group is
 * offline, so its project keeps the old name, or the new name merges it with a project on a linked server.
 */
export function useProjectRename(project: ProjectGroup) {
  const list = useStore(servers.list);
  const [pending, setPending] = useState<{ kind: "offline" | "merge"; name: string } | null>(null);
  const offline = offlineProjectServers(project, list);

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

  let confirmation: RenameConfirmation = { title: "", description: "" };
  if (pending?.kind === "offline") {
    confirmation = describeOfflineRename(project, list, offline);
  } else if (pending?.kind === "merge") {
    const joining = servers.mergesWith(project.id, pending.name).map((member) => member.server);
    confirmation = describeMergeRename(project, pending.name, list, joining);
  }

  const dialog = (
    <AlertDialog open={pending !== null} onOpenChange={(open) => !open && setPending(null)}>
      <AlertDialogContent size="sm">
        <AlertDialogHeader>
          <AlertDialogTitle>{confirmation.title}</AlertDialogTitle>
          <AlertDialogDescription>{confirmation.description}</AlertDialogDescription>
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
  const memberServers = projectServers(project);
  // A group on several servers deletes from one server or from all; the first server of the app is picked.
  const [deleteFrom, setDeleteFrom] = useState<string | null>(null);
  const deleteTarget = deleteFrom ?? memberServers[0] ?? "";
  const [creatingBot, setCreatingBot] = useState(false);
  // Stays mounted after first open so the dialog's closing transition runs cleanly.
  const [creatingBotLoaded, setCreatingBotLoaded] = useState(false);
  if (creatingBot && !creatingBotLoaded) {
    setCreatingBotLoaded(true);
  }

  // The menu closes after the dialog opens, so it must leave the focus in the dialog's name field.
  const openingDialog = useRef(false);

  const createBot = () => {
    openingDialog.current = true;
    setCreatingBot(true);
  };

  const showFolders = () => {
    openingDialog.current = true;
    openPreferences("projects", project.id);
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

          <ContextMenuItem onClick={showFolders}>
            <FolderIcon className={ICON} />
            Folders…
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

      {creatingBotLoaded && (
        <Suspense fallback={null}>
          <NewBotDialog open={creatingBot} onOpenChange={setCreatingBot} projectId={project.id} />
        </Suspense>
      )}

      <AlertDialog open={confirmingDelete} onOpenChange={setConfirmingDelete}>
        <AlertDialogContent size="sm">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {project.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              {memberServers.length > 1 && (
                <>
                  {project.name} is on{" "}
                  {joinNames(memberServers.map((key) => serverNameOf(list, key)))}.{" "}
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
                  {key === ALL ? "From all servers" : `From ${serverNameOf(list, key, true)}`}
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
