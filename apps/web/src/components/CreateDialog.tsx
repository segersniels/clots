import { Character, type Gaze } from "@clots/character";
import type { BotColor, BotId, BotShape } from "@clots/contracts";
import { useNavigate } from "@tanstack/react-router";
import { ChevronLeftIcon, ChevronRightIcon, LaptopIcon, ServerIcon } from "lucide-react";
import {
  useRef,
  useState,
  type ComponentProps,
  type FormEvent,
  type ReactNode,
  type SyntheticEvent,
} from "react";
import { flushSync } from "react-dom";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useMountEffect } from "@/hooks/use-mount-effect";
import { openPreferences } from "@/lib/preferences-page.ts";

import { client, isDesktopLocal, servers, useStore } from "../client.ts";
import { untilListed } from "../lib/until-listed.ts";
import {
  TEMPLATES,
  hasErrorTag,
  type AppServer,
  type BotTemplate,
  type ProjectCreateFailure,
  projectFolders,
} from "@clots/client-runtime";
import { CharacterPicker } from "./CharacterPicker.tsx";
import { Dialog, DialogFooter, DialogHeader, DialogTitle, FILLED_FIELD } from "./Dialog.tsx";
import { ProjectSelect, ServerSelect } from "./ProjectPicker.tsx";
import { TemplateList, TemplatePage } from "./Templates.tsx";

/** The motion of the views of the New bot dialog: they slide 16 px and fade. Reduced motion keeps the fade. */
const VIEW =
  "transition-[opacity,translate] duration-200 ease-out motion-reduce:transition-opacity";

const HIDDEN_LEFT = "pointer-events-none -translate-x-4 opacity-0 motion-reduce:translate-none";

const HIDDEN_RIGHT = "pointer-events-none translate-x-4 opacity-0 motion-reduce:translate-none";

/** The characters from the middle of the name field to its edge, where the eyes of the preview look furthest aside. */
const NAME_HALF_WIDTH = 14;

/** The bot that the operator just created. Its page opens the details pane, so the operator writes its instructions next. */
let createdBot: BotId | null = null;

/** Checks whether the operator just created this bot, and forgets it, so the page reacts only once. */
export function takeCreatedBot(botId: BotId) {
  if (createdBot !== botId) {
    return false;
  }

  createdBot = null;

  return true;
}

/** Makes the preview look down at the caret, so it reads along while the operator types its name. */
function gazeAtCaret(event: SyntheticEvent<HTMLInputElement>): Gaze {
  const field = event.currentTarget;

  // The field centers its text, so the caret moves out from the middle.
  const offset = (field.selectionStart ?? 0) - field.value.length / 2;

  return { x: Math.max(-1, Math.min(1, offset / NAME_HALF_WIDTH)) * 0.9, y: 1 };
}

/** Holds the fields of a create dialog. Enter in a field submits it. */
export function CreateDialogForm({
  onSubmit,
  children,
  className = "",
  inert,
}: {
  onSubmit: (event: FormEvent) => void;
  children: ReactNode;
  className?: string;
  inert?: boolean;
}) {
  return (
    <form onSubmit={onSubmit} inert={inert} className={`flex flex-col ${className}`}>
      {children}
    </form>
  );
}

/** Shows the characters at the top of a create dialog, standing on one line. */
export function CreateDialogHero({ children }: { children: ReactNode }) {
  return <div className="mt-5 mb-[22px] flex h-20 items-end justify-center gap-1">{children}</div>;
}

/**
 * The name field of a create dialog. It has the focus when the dialog opens, and it rests lighter than
 * the other fields. A field for something other than a name gives its own `aria-label`.
 */
export function CreateDialogName(
  props: Omit<ComponentProps<typeof Input>, "className" | "autoFocus" | "required">,
) {
  return (
    <Input
      aria-label="Name"
      {...props}
      required
      autoFocus
      className={`h-10 text-center text-[15px] md:text-[15px] ${FILLED_FIELD} bg-muted/45 dark:bg-muted/45`}
    />
  );
}

/** Shows three clots side by side, grey by default: a group of bots, as a project or a server is. */
export function ClotGroup({
  colors = ["gray", "gray", "gray"],
}: {
  colors?: readonly [BotColor, BotColor, BotColor];
}) {
  return (
    <>
      <Character shape="drop" color={colors[0]} size={36} />
      <Character shape="tumble" color={colors[1]} size={50} />
      <Character shape="bean" color={colors[2]} size={40} />
    </>
  );
}

/** Tells the operator that there are no bots yet and offers to create the first one. */
export function NoBots() {
  const [creating, setCreating] = useState<"form" | "templates" | false>(false);

  return (
    // The bot list arrives a moment after the page opens, so the empty state waits before it fades in.
    <div className="flex flex-col items-center transition-opacity delay-300 duration-200 ease-out starting:opacity-0">
      <div className="mb-3.5 flex items-end gap-1">
        <Character shape="drop" color="blue" size={48} />
        <Character shape="tumble" color="pink" size={68} />
        <Character shape="bean" color="green" size={54} />
      </div>
      <h2 className="mb-1 text-xl font-semibold tracking-[-0.01em]">No bots yet</h2>
      <div className="mt-3.5 flex items-center gap-2">
        <Button className="h-8 rounded-full px-3.5" onClick={() => setCreating("form")}>
          New bot
        </Button>
        <Button
          variant="secondary"
          className="h-8 rounded-full px-3.5"
          onClick={() => setCreating("templates")}
        >
          Start from a template
        </Button>
      </div>

      <NewBotDialog
        open={creating !== false}
        onOpenChange={(open) => setCreating(open && creating)}
        projectId={null}
        startOnTemplates={creating === "templates"}
      />
    </div>
  );
}

/** Creates a bot, then opens it. The operator can start from a template, which fills the form. */
export function NewBotDialog({
  open,
  onOpenChange,
  projectId,
  name = "",
  startOnTemplates = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The project that the dialog proposes, such as the one of the bot that is open. */
  projectId: string | null;
  /** The name that the dialog proposes, such as a search that found no bot. */
  name?: string;
  /** Opens the dialog on the list of templates, such as from the empty state. */
  startOnTemplates?: boolean;
}) {
  const goBack = useRef<(() => void) | null>(null);

  return (
    <Dialog
      open={open}
      onOpenChange={(next, details) => {
        // In the templates, Escape goes back one view, like the back button.
        if (!next && details.reason === "escape-key" && goBack.current !== null) {
          details.cancel();
          goBack.current();

          return;
        }

        onOpenChange(next);
      }}
    >
      <NewBotForm
        projectId={projectId}
        proposedName={name}
        startOnTemplates={startOnTemplates}
        goBackRef={goBack}
        onClose={() => onOpenChange(false)}
      />
    </Dialog>
  );
}

/**
 * Holds the fields of a new bot, and the templates in the same dialog: their list and the page of
 * one template. The three views share one grid cell, so the dialog keeps its height. It mounts with
 * the dialog, so each open starts fresh.
 */
function NewBotForm({
  projectId: proposedProject,
  proposedName,
  startOnTemplates,
  goBackRef,
  onClose,
}: {
  projectId: string | null;
  proposedName: string;
  startOnTemplates: boolean;
  /** Receives what Escape does in the current view. The form view leaves it empty, so Escape closes the dialog. */
  goBackRef: { current: (() => void) | null };
  /** Closes the dialog, after a create or to open the folders of the project. */
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const [view, setView] = useState<"form" | "list" | "page">(startOnTemplates ? "list" : "form");
  const [viewing, setViewing] = useState<BotTemplate>();
  const [template, setTemplate] = useState<BotTemplate | null>(null);
  const [name, setName] = useState(proposedName);
  const [color, setColor] = useState<BotColor>("blue");
  const [shape, setShape] = useState<BotShape>("bean");
  const [projectId, setProjectId] = useState(proposedProject);
  const serverList = useStore(servers.list);
  const projects = useStore(client.projects);

  // Only servers that already have the project can hold the bot. New bot never creates a project.
  const chosenProject = projects.find((project) => project.id === projectId);
  const shownServers = serverList.filter((server) => server.state !== "cannot_connect");

  const folders = chosenProject === undefined ? [] : projectFolders(chosenProject, serverList);

  /** Gives the chosen project's folder on a server. A server without the project cannot hold the bot. */
  const folderOf = (server: AppServer) => {
    if (chosenProject === undefined) {
      return null;
    }

    const folder = folders.find((each) => each.server.key === server.key);

    return folder?.state === "member" ? folder.directory : undefined;
  };

  const canAddFolder = folders.some((folder) => folder.state === "candidate");
  const serverChoices = shownServers.filter((server) => folderOf(server) !== undefined);
  const [chosenServer, setChosenServer] = useState<string>();
  const serverKey = serverChoices.some((server) => server.key === chosenServer)
    ? chosenServer!
    : (serverChoices[0]?.key ?? "");
  const [gaze, setGaze] = useState<Gaze>();
  const [creating, setCreating] = useState(false);
  const nameField = useRef<HTMLInputElement>(null);
  const pill = useRef<HTMLButtonElement>(null);

  // The last template stays in the line under the name while the line fades out after Clear.
  const [lastTemplate, setLastTemplate] = useState<BotTemplate | null>(null);

  /** Builds what Escape does in a view. The form has none, so Escape closes the dialog. */
  const backFrom = (shown: typeof view) => {
    if (shown === "form") {
      return null;
    }

    if (shown === "page") {
      return () => showView("list");
    }

    return () => showForm("pill");
  };

  const showView = (next: "list" | "page") => {
    goBackRef.current = backFrom(next);
    setView(next);
  };

  /** Shows the form. The focus goes back where the operator left it, or on the name of a picked template, selected so typing replaces it. */
  const showForm = (focus: "name" | "pill") => {
    goBackRef.current = null;

    // The form is inert until it shows, so it can take the focus only after the render.
    flushSync(() => setView("form"));

    if (focus === "name") {
      nameField.current?.select();

      return;
    }

    pill.current?.focus();
  };

  useMountEffect(() => {
    goBackRef.current = backFrom(view);
  });

  const openTemplate = (picked: BotTemplate) => {
    setViewing(picked);
    showView("page");
  };

  const pickTemplate = (picked: BotTemplate) => {
    setLastTemplate(picked);
    setTemplate(picked);
    setName(picked.name);
    setShape(picked.shape);
    setColor(picked.color);
    showForm("name");
  };

  const clearTemplate = () => {
    setTemplate(null);
    setName("");
    setShape("bean");
    setColor("blue");
    nameField.current?.focus();
  };

  const create = async (event: FormEvent) => {
    event.preventDefault();
    setCreating(true);
    const request = {
      name: name.trim(),
      instructions: template?.instructions ?? "",
      color,
      shape,
      projectId,
      skills: template?.skills ?? [],
    };

    try {
      const bot = await client.createBot(request, serverKey);
      await untilListed(bot.id);
      createdBot = bot.id;
      onClose();
      await navigate({ to: "/bots/$botId", params: { botId: bot.id } });
    } catch (error) {
      setCreating(false);

      throw error;
    }

    setCreating(false);
  };

  const shownTemplate = template ?? lastTemplate;

  return (
    <>
      <DialogHeader>
        {view !== "form" && (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="-ml-1.5"
            onClick={() => (view === "page" ? showView("list") : showForm("pill"))}
          >
            <ChevronLeftIcon />
            <span className="sr-only">Back</span>
          </Button>
        )}
        <DialogTitle className={view === "page" ? "sr-only" : "mr-auto text-[15px] font-semibold"}>
          {view === "form" && "New bot"}
          {view === "list" && "Templates"}
          {view === "page" && viewing?.name}
        </DialogTitle>
        {view === "page" && <span className="mr-auto" />}
        {view === "form" && (
          <button
            ref={pill}
            type="button"
            onClick={() => showView("list")}
            className="flex h-7 items-center gap-1.5 rounded-full bg-muted/60 pr-2.5 pl-1.5 text-[13px] font-medium outline-none transition-colors duration-150 hover:bg-muted focus-visible:ring-1 focus-visible:ring-ring/40"
          >
            <Character shape="trio" color="purple" size={18} />
            Templates
            <ChevronRightIcon className="size-[13px] text-muted-foreground" />
          </button>
        )}
      </DialogHeader>

      <div className="relative grid">
        <CreateDialogForm
          onSubmit={create}
          inert={view !== "form"}
          className={`col-start-1 row-start-1 ${VIEW} ${view === "form" ? "" : HIDDEN_LEFT}`}
        >
          <CreateDialogHero>
            <Character shape={shape} color={color} size={76} gaze={gaze} />
          </CreateDialogHero>

          <CreateDialogName
            ref={nameField}
            value={name}
            onChange={(event) => setName(event.target.value)}
            onFocus={(event) => setGaze(gazeAtCaret(event))}
            onSelect={(event) => setGaze(gazeAtCaret(event))}
            onBlur={() => setGaze(undefined)}
            placeholder="Name your bot"
          />

          {/* Says which template filled the form. It takes no room, so the form does not move when it shows. */}
          <div className="relative h-0">
            <div
              inert={template === null}
              className={`absolute inset-x-0 top-[7px] flex items-center justify-center gap-1.5 text-[12.5px] text-muted-foreground ${VIEW} ${
                template === null
                  ? "pointer-events-none -translate-y-1 opacity-0 motion-reduce:translate-none"
                  : ""
              }`}
            >
              <span>From the {shownTemplate?.name} template</span>
              <span aria-hidden>·</span>
              <button
                type="button"
                onClick={clearTemplate}
                className="underline decoration-muted-foreground/50 underline-offset-2 outline-none hover:text-foreground focus-visible:text-foreground"
              >
                Clear
              </button>
            </div>
          </div>

          <div className="mt-[26px]">
            <CharacterPicker
              compact
              color={color}
              shape={shape}
              onColorChange={setColor}
              onShapeChange={setShape}
            />
          </div>

          <DialogFooter submitLabel="Create bot" disabled={creating || name.trim() === ""}>
            <div className="mb-2 flex w-full gap-2 sm:mr-auto sm:mb-0 sm:w-fit">
              <ProjectSelect
                projectId={projectId}
                onChange={(next) => {
                  setProjectId(next);
                  setChosenServer(undefined);
                }}
                className="flex-1 sm:flex-none"
              />
              {serverList.length > 1 && (
                <ServerSelect
                  serverKey={serverKey}
                  onChange={setChosenServer}
                  choices={shownServers}
                  folderOf={folderOf}
                  {...(canAddFolder && chosenProject !== undefined
                    ? {
                        onAddFolder: () => {
                          onClose();
                          openPreferences("projects", chosenProject.id);
                        },
                      }
                    : {})}
                  className="flex-1 sm:flex-none"
                />
              )}
            </div>
          </DialogFooter>
        </CreateDialogForm>

        <div
          inert={view !== "list"}
          className={`absolute inset-0 ${VIEW} ${view === "list" ? "" : view === "page" ? HIDDEN_LEFT : HIDDEN_RIGHT}`}
        >
          <TemplateList templates={TEMPLATES} active={view === "list"} onOpen={openTemplate} />
        </div>

        {/* The page reaches the dialog's edges, so its body scrolls under the floating header. */}
        <div
          inert={view !== "page"}
          className={`absolute -inset-x-6 -top-12 -bottom-5 ${VIEW} ${view === "page" ? "" : HIDDEN_RIGHT}`}
        >
          {viewing !== undefined && (
            <TemplatePage
              template={viewing}
              active={view === "page"}
              onBack={() => showView("list")}
              onUse={() => pickTemplate(viewing)}
            />
          )}
        </div>
      </div>
    </>
  );
}

/** Creates a project. The new project then shows in the sidebar. */
export function NewProjectDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog title="New project" open={open} onOpenChange={onOpenChange}>
      <NewProjectForm onCreated={() => onOpenChange(false)} />
    </Dialog>
  );
}

/** Names the server of a new project in its hints: the server, this device, or the server's name. */
const placeName = (serverName: string | undefined) => {
  if (serverName === undefined) {
    return "the server";
  }

  return serverName === "This device" ? "this device" : serverName;
};

/** Holds the fields of a new project. With two or more connected servers, it asks for a folder on each. */
function NewProjectForm({ onCreated }: { onCreated: () => void }) {
  const serverList = useStore(servers.list);
  const connected = serverList.filter((server) => server.state === "connected");

  // Offline servers cannot create the project, so they get no row.
  if (connected.length > 1) {
    return <NewProjectFoldersForm serverList={connected} onCreated={onCreated} />;
  }

  return <NewProjectDirectoryForm onCreated={onCreated} />;
}

/** Holds the name of a new project and its folder on each connected server. It mounts with the dialog, so each open starts fresh. */
function NewProjectFoldersForm({
  serverList,
  onCreated,
}: {
  serverList: ReadonlyArray<AppServer>;
  onCreated: () => void;
}) {
  const [name, setName] = useState("");
  const [folders, setFolders] = useState<ReadonlyMap<string, string>>(new Map());
  const [missingOn, setMissingOn] = useState<ReadonlyArray<string>>([]);
  const [createFailed, setCreateFailed] = useState(false);
  const [creating, setCreating] = useState(false);

  const create = async (event: FormEvent) => {
    event.preventDefault();
    setCreating(true);
    setMissingOn([]);
    setCreateFailed(false);

    try {
      await client.createProjectOnServers(name.trim(), folders);
      onCreated();
    } catch (error) {
      // A create without folders goes to this device alone, and its failure names no server.
      const missing = (error as Partial<ProjectCreateFailure>).missingOn ?? [];
      setMissingOn(missing);
      setCreateFailed(missing.length === 0);
    }

    setCreating(false);
  };

  return (
    <CreateDialogForm onSubmit={create}>
      <CreateDialogHero>
        <ClotGroup />
      </CreateDialogHero>

      <CreateDialogName
        value={name}
        onChange={(event) => setName(event.target.value)}
        placeholder="Name your project"
      />

      <div className="mt-[22px] flex flex-col gap-[7px]">
        <span className="px-1 text-[0.8125rem] text-muted-foreground">Folders</span>
        <div className="flex flex-col gap-2">
          {serverList.map((server) => {
            const ServerKindIcon = server.primary && isDesktopLocal() ? LaptopIcon : ServerIcon;

            return (
              <div key={server.key} className="flex items-center gap-2">
                <span className="flex w-[150px] shrink-0 items-center gap-1.5 pl-1 text-[0.8125rem]">
                  <ServerKindIcon className="size-3.5 shrink-0 text-muted-foreground" />
                  <span className="truncate">{server.name}</span>
                </span>
                <Input
                  aria-label={`Folder on ${server.name}`}
                  value={folders.get(server.key) ?? ""}
                  onChange={(event) => {
                    setFolders(new Map(folders).set(server.key, event.target.value));
                    setMissingOn(missingOn.filter((key) => key !== server.key));
                  }}
                  aria-invalid={missingOn.includes(server.key)}
                  spellCheck={false}
                  autoCorrect="off"
                  autoCapitalize="off"
                  placeholder="Not on this server"
                  className={`h-10 min-w-0 flex-1 px-3 font-mono placeholder:font-sans text-[13.5px] md:text-[13.5px] ${FILLED_FIELD}`}
                />
              </div>
            );
          })}
        </div>
        <p className="px-1 text-[12.5px] text-muted-foreground">
          Each server works in its own folder. Leave one empty to keep the project off it.
        </p>
        {missingOn.map((key) => (
          <p key={key} role="alert" className="px-1 text-[12.5px] text-destructive">
            This directory does not exist on{" "}
            {placeName(serverList.find((server) => server.key === key)?.name)}.
          </p>
        ))}
        {createFailed && (
          <p role="alert" className="px-1 text-[12.5px] text-destructive">
            The server did not create this project. Try again.
          </p>
        )}
      </div>

      <DialogFooter submitLabel="Create project" disabled={creating || name.trim() === ""} />
    </CreateDialogForm>
  );
}

/** Holds the fields of a new project on one server. It mounts with the dialog, so each open starts fresh. */
function NewProjectDirectoryForm({ onCreated }: { onCreated: () => void }) {
  const [name, setName] = useState("");
  const [directory, setDirectory] = useState("");
  const [directoryMissing, setDirectoryMissing] = useState(false);
  const [createFailed, setCreateFailed] = useState(false);
  const [creating, setCreating] = useState(false);
  const serverList = useStore(servers.list);
  const [serverKey, setServerKey] = useState(() => servers.list.get()[0]?.key ?? "");
  const serverName = serverList.find((server) => server.key === serverKey)?.name;
  const place = placeName(serverList.length > 1 ? serverName : undefined);

  const create = async (event: FormEvent) => {
    event.preventDefault();
    setCreating(true);
    setDirectoryMissing(false);
    setCreateFailed(false);
    const projectDirectory = directory.trim() === "" ? null : directory.trim();

    try {
      await client.createProject(name.trim(), projectDirectory, serverKey);
      onCreated();
    } catch (error) {
      if (hasErrorTag(error, "ProjectDirectoryNotFound")) {
        // The server rejects a directory that does not exist on the host.
        setDirectoryMissing(true);
      } else {
        setCreateFailed(true);
      }
    }

    setCreating(false);
  };

  return (
    <CreateDialogForm onSubmit={create}>
      <CreateDialogHero>
        <ClotGroup />
      </CreateDialogHero>

      <CreateDialogName
        value={name}
        onChange={(event) => setName(event.target.value)}
        placeholder="Name your project"
      />

      <div className="mt-[22px] flex flex-col gap-[7px]">
        <label htmlFor="project-directory" className="px-1 text-[0.8125rem] text-muted-foreground">
          Directory
        </label>
        <Input
          id="project-directory"
          value={directory}
          onChange={(event) => {
            setDirectory(event.target.value);
            setDirectoryMissing(false);
          }}
          aria-invalid={directoryMissing}
          aria-describedby="project-directory-hint"
          placeholder="~/code/my-project"
          className={`h-10 px-3 font-mono text-[13.5px] md:text-[13.5px] ${FILLED_FIELD}`}
        />
        <p id="project-directory-hint" className="px-1 text-[12.5px] text-muted-foreground">
          Optional. A folder on {place}. The bots of this project work in it.
        </p>
        {directoryMissing && (
          <p role="alert" className="px-1 text-[12.5px] text-destructive">
            This directory does not exist on {place}.
          </p>
        )}
        {createFailed && (
          <p role="alert" className="px-1 text-[12.5px] text-destructive">
            The server did not create this project. Try again.
          </p>
        )}
      </div>

      <DialogFooter submitLabel="Create project" disabled={creating || name.trim() === ""}>
        {serverList.length > 1 && (
          <ServerSelect
            serverKey={serverKey}
            onChange={setServerKey}
            choices={serverList.filter((server) => server.state !== "cannot_connect")}
            className="mb-2 w-full sm:mr-auto sm:mb-0 sm:w-fit"
          />
        )}
      </DialogFooter>
    </CreateDialogForm>
  );
}
