import { PERSONAL, type AppServer } from "@clots/client-runtime";
import { FolderIcon, FolderPlusIcon, ServerIcon } from "lucide-react";

import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import { client, useStore } from "../client.ts";

/** Lists the places where a bot can work: Personal, then each project. */
function useProjectOptions() {
  const projects = useStore(client.projects);

  return [
    { label: "Personal", value: PERSONAL },
    ...projects.map((project) => ({ label: project.name, value: project.id })),
  ];
}

/** The look of a small select in a dialog footer: a filled button with an icon, the value and a chevron. */
export const FOOTER_SELECT_TRIGGER =
  "justify-center gap-[5px] rounded-[10px] border-transparent bg-muted/45 px-2.5 font-medium data-[size=default]:h-[34px] dark:bg-muted/45 [&_svg]:size-3.5";

/** Chooses the project of a bot with a small button, for a dialog footer. It shows only the name, without the path. */
export function ProjectSelect({
  projectId,
  onChange,
  className = "",
}: {
  projectId: string | null;
  onChange: (projectId: string | null) => void;
  className?: string;
}) {
  const options = useProjectOptions();
  const projectName = options.find((option) => option.value === (projectId ?? PERSONAL))?.label;

  return (
    <Select
      items={options}
      value={projectId ?? PERSONAL}
      onValueChange={(value) => onChange(value === PERSONAL ? null : (value as string))}
    >
      <SelectTrigger
        aria-label="Works in"
        title={projectName ?? "Works in"}
        className={`${FOOTER_SELECT_TRIGGER} ${className}`}
      >
        <FolderIcon className="text-muted-foreground" />
        {/* A long project name would push the submit button out of the footer, so it truncates. */}
        <SelectValue className="max-w-32">
          <span className="min-w-0 truncate">{projectName}</span>
        </SelectValue>
      </SelectTrigger>
      <SelectContent align="start">
        <SelectGroup>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}

/** The value of the menu item that adds the project to another server. It is no server. */
const ADD_FOLDER = "add-folder";

/**
 * Chooses the server of a bot or a project with a small button, for a dialog footer. A server that
 * is not connected cannot be picked. With `folderOf`, each server shows the project's folder on it,
 * and a server without the project cannot be picked. `onAddFolder` adds an item below the servers
 * that opens the folders of the project.
 */
export function ServerSelect({
  serverKey,
  onChange,
  choices,
  folderOf,
  onAddFolder,
  className = "",
}: {
  serverKey: string;
  onChange: (serverKey: string) => void;
  choices: ReadonlyArray<AppServer>;
  /** Gives the project's folder on a server: a path, null without a folder, or undefined when the server does not have the project. */
  folderOf?: (server: AppServer) => string | null | undefined;
  onAddFolder?: () => void;
  className?: string;
}) {
  const options = [
    ...choices.map((server) => ({ label: server.name, value: server.key })),
    { label: "Add folder…", value: ADD_FOLDER },
  ];
  const serverName = choices.find((server) => server.key === serverKey)?.name;

  return (
    <Select
      items={options}
      value={serverKey}
      onValueChange={(value) => {
        if (value === ADD_FOLDER) {
          onAddFolder?.();

          return;
        }

        if (value !== null) {
          onChange(value as string);
        }
      }}
    >
      <SelectTrigger
        aria-label="Server"
        title={serverName ?? "Server"}
        className={`${FOOTER_SELECT_TRIGGER} ${className}`}
      >
        <ServerIcon className="text-muted-foreground" />
        {/* The value is a flex box, which shows no ellipsis, so the name truncates in its own span. */}
        <SelectValue className="max-w-16">
          <span className="min-w-0 truncate">{serverName}</span>
        </SelectValue>
      </SelectTrigger>
      {/* The menu grows to its longest server name and folder, so neither is cut. */}
      <SelectContent align="start" className="w-auto min-w-(--anchor-width)">
        <SelectGroup>
          {choices.map((server) => {
            const folder = folderOf === undefined ? null : folderOf(server);
            const offline = server.state !== "connected";

            // A server that cannot be picked says why, so it does not look like a heading.
            let note = folder ?? null;
            if (offline) {
              note = "Offline";
            } else if (folder === undefined) {
              note = "No folder";
            }

            return (
              <SelectItem
                key={server.key}
                value={server.key}
                disabled={offline || folder === undefined}
              >
                <span className="flex min-w-0 flex-col">
                  {server.name}
                  {note !== null && (
                    <span className="max-w-64 truncate text-xs text-muted-foreground">{note}</span>
                  )}
                </span>
              </SelectItem>
            );
          })}
        </SelectGroup>
        {onAddFolder !== undefined && (
          <>
            <SelectSeparator />
            {/* The menu has its padding on each group, so this item needs a group of its own. */}
            <SelectGroup>
              <SelectItem value={ADD_FOLDER}>
                <FolderPlusIcon className="text-muted-foreground" />
                Add folder…
              </SelectItem>
            </SelectGroup>
          </>
        )}
      </SelectContent>
    </Select>
  );
}
