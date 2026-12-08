import {
  groupWithProject,
  hasErrorTag,
  projectFolders,
  projectLocations,
  type ProjectFolder,
  type ProjectGroup,
} from "@clots/client-runtime";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { useState, type KeyboardEvent } from "react";

import { client, servers, useStore } from "@/client.ts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { showPreferencesPage } from "@/lib/preferences-page.ts";
import { DialogHeader, DialogTitle, FILLED_FIELD } from "./Dialog.tsx";
import { SECTION_LABEL } from "./ServersSetting.tsx";

/** Lists the projects in the order of the sidebar, or shows the folders of one of them. */
export function ProjectsPage({ open, groupId }: { open: boolean; groupId: string | null }) {
  const groups = useStore(client.projects, open);
  const group = groupId === null ? undefined : groupWithProject(groups, groupId);

  // A group that is gone, such as one deleted on another device, leaves the list in its place.
  if (group !== undefined) {
    return <ProjectPage group={group} open={open} />;
  }

  return <ProjectList groups={groups} open={open} />;
}

/** Lists the projects, each with the servers that have it. A row opens the folders of its project. */
function ProjectList({ groups, open }: { groups: ReadonlyArray<ProjectGroup>; open: boolean }) {
  const list = useStore(servers.list, open);

  return (
    <>
      <DialogHeader>
        <DialogTitle className="mr-auto text-[15px] font-semibold">Projects</DialogTitle>
      </DialogHeader>
      <div className="mt-4 flex flex-col gap-1">
        {groups.map((group) => (
          <Button
            key={group.id}
            variant="ghost"
            onClick={() => showPreferencesPage("projects", group.id)}
            className="flex h-9 w-full items-center justify-start gap-0.5 rounded-xl bg-muted/60 pr-1 pl-2.5 text-[0.8125rem] font-normal hover:bg-muted"
          >
            <span className="shrink-0">{group.name}</span>
            <span className="ml-2 min-w-0 truncate text-muted-foreground">
              {projectLocations(group, list)
                .map((location) => location.server)
                .join(", ")}
            </span>
            <span className="ml-auto flex size-7 shrink-0 items-center justify-center">
              <ChevronRightIcon className="text-muted-foreground" />
            </span>
          </Button>
        ))}
      </div>
    </>
  );
}

/** Shows the folder of a project on each of its servers and on the linked servers that can get it. */
function ProjectPage({ group, open }: { group: ProjectGroup; open: boolean }) {
  const list = useStore(servers.list, open);
  const folders = projectFolders(group, list);
  const [missingOn, setMissingOn] = useState<string | null>(null);
  const missingName = folders.find((folder) => folder.server.key === missingOn)?.server.name;

  return (
    <>
      <DialogHeader>
        <Button
          variant="ghost"
          size="icon-sm"
          className="-ml-1.5"
          onClick={() => showPreferencesPage("projects")}
        >
          <ChevronLeftIcon />
          <span className="sr-only">Back</span>
        </Button>
        <DialogTitle className="mr-auto truncate text-[15px] font-semibold">
          {group.name}
        </DialogTitle>
      </DialogHeader>
      <div className="mt-4 flex flex-col gap-1">
        <div className="flex h-7 items-center">
          <span className={SECTION_LABEL}>Folders</span>
        </div>
        <div className="flex flex-col gap-2">
          {folders.map((folder) => (
            // A new directory from the server, such as after a save, starts the field over.
            <FolderRow
              key={`${folder.server.key} ${folder.state} ${folder.directory ?? ""}`}
              groupId={group.id}
              folder={folder}
              missing={missingOn === folder.server.key}
              onMissingChange={(missing) =>
                setMissingOn((current) => {
                  if (missing) {
                    return folder.server.key;
                  }

                  return current === folder.server.key ? null : current;
                })
              }
            />
          ))}
        </div>
        {missingName !== undefined && (
          <p role="alert" className="mt-1 ml-[158px] text-[12.5px] text-destructive">
            This directory does not exist on {missingName}.
          </p>
        )}
      </div>
    </>
  );
}

/** One server's folder of a project. It saves on Enter or when it loses the focus, only when it changed. */
function FolderRow({
  groupId,
  folder,
  missing,
  onMissingChange,
}: {
  groupId: string;
  folder: ProjectFolder;
  missing: boolean;
  onMissingChange: (missing: boolean) => void;
}) {
  const saved = folder.directory ?? "";
  const [value, setValue] = useState(saved);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (saving || value.trim() === saved) {
      return;
    }

    setSaving(true);
    try {
      await servers.setProjectFolder(groupId, folder.server.key, value);
      onMissingChange(false);
    } catch (error) {
      setSaving(false);
      if (!hasErrorTag(error, "ProjectDirectoryNotFound")) {
        throw error;
      }

      // The field keeps the typed text, so the operator can correct it.
      onMissingChange(true);

      return;
    }

    setSaving(false);
  };

  const saveOnEnter = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      void save();
    }
  };

  return (
    <div className="flex items-center gap-2">
      <span className="w-[150px] shrink-0 truncate pl-1 text-[0.8125rem]">
        {folder.server.name}
        {folder.offline && <span className="text-muted-foreground"> offline</span>}
      </span>
      <Input
        aria-label={`Folder on ${folder.server.name}`}
        value={value}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={saveOnEnter}
        onBlur={() => void save()}
        disabled={folder.disabled}
        aria-invalid={missing}
        spellCheck={false}
        autoCorrect="off"
        autoCapitalize="off"
        placeholder={folder.state === "member" ? "No folder" : "Not on this server"}
        className={`h-9 min-w-0 flex-1 rounded-xl px-3 font-mono placeholder:font-sans text-[13px] md:text-[13px] ${FILLED_FIELD} disabled:opacity-50`}
      />
    </div>
  );
}
