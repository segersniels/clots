import type { BotColor, BotShape } from "@clots/contracts";
import { usePreventRemove, useRouter } from "expo-router";
import { ChevronLeft, ChevronRight } from "lucide-react-native";
import { useState } from "react";
import { Pressable, useWindowDimensions, View } from "react-native";

import { Character } from "@/components/character";
import { CharacterPicker } from "@/components/character-picker";
import {
  Sheet,
  SheetAction,
  SheetBody,
  SheetControl,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { useStore } from "@/hooks/use-store";
import { useCssVariable } from "@/hooks/use-css-variable";
import type { Server } from "@/utils/server";

import { projectFolders, TEMPLATES, type AppServer, type BotTemplate } from "@clots/client-runtime";
import { ProjectSelect, ServerSelect } from "./project-select";
import { TemplateList, TemplatePage } from "./templates";
import { Text, TextInput } from "@/components/ui/text";

/** The width under which the header leaves out the chevron of the Templates pill, so the pill stays clear of the title. */
const NARROW_WIDTH = 380;

/** The views of the screen: the fields of the bot, the list of templates, and the page of one template. */
type NewBotView = "form" | "list" | "page";

/** Goes back one view of the sheet, from the place of the left control of its header. */
function BackButton({ onPress }: { onPress: () => void }) {
  const foreground = useCssVariable("--foreground");

  return (
    <SheetControl
      accessibilityLabel="Back"
      onPress={onPress}
      className="size-11 items-center justify-center"
    >
      <ChevronLeft size={24} color={foreground} />
    </SheetControl>
  );
}

/**
 * Creates a bot in a sheet, then opens it, as the dialog of the web client does. The operator can
 * start from a template, which fills the form. The thread of the new bot asks for its instructions.
 */
export function NewBot({
  server: { client },
  projectId: proposedProject,
  proposedName,
  startOnTemplates,
}: {
  server: Server;
  /** The project that the screen proposes, such as the one of the bot that was open. */
  projectId: string | null;
  /** The name that the screen proposes, such as a search that found no bot. */
  proposedName: string;
  /** Opens the screen on the list of templates, such as from the empty state. */
  startOnTemplates: boolean;
}) {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const mutedForeground = useCssVariable("--muted-foreground");
  const [view, setView] = useState<NewBotView>(startOnTemplates ? "list" : "form");
  const [viewing, setViewing] = useState<BotTemplate>();
  const [template, setTemplate] = useState<BotTemplate | null>(null);
  const [name, setName] = useState(proposedName);
  const [color, setColor] = useState<BotColor>("blue");
  const [shape, setShape] = useState<BotShape>("bean");
  const [projectId, setProjectId] = useState(proposedProject);
  const serverList = useStore(client.list);
  const projects = useStore(client.projects);

  // Only servers that already have the project can hold the bot. New bot never creates a project.
  const chosenProject = projects.find((project) => project.id === projectId);
  const shownServers = serverList.filter((server) => server.state === "connected");

  /** Tells why a server cannot hold the bot: it does not have the chosen project. */
  const missingNote = (server: AppServer) =>
    chosenProject === undefined ||
    chosenProject.members.some((member) => member.server === server.key)
      ? undefined
      : `No ${chosenProject.name} here`;

  const folders = chosenProject === undefined ? [] : projectFolders(chosenProject, serverList);

  /** Finds the folder of the chosen project on a server, which the server menu shows. */
  const folderOf = (server: AppServer) =>
    folders.find((folder) => folder.server.key === server.key)?.directory ?? null;

  const serverChoices = shownServers.filter((server) => missingNote(server) === undefined);
  const [chosenServer, setChosenServer] = useState<string>();
  const serverKey = serverChoices.some((server) => server.key === chosenServer)
    ? chosenServer!
    : (serverChoices[0]?.key ?? "");
  const [creating, setCreating] = useState(false);
  const disabled = creating || name.trim() === "";

  // In the templates, the back button and the back gesture go back one view and stay on the screen.
  usePreventRemove(view !== "form", () => setView(view === "page" ? "list" : "form"));

  const openTemplate = (picked: BotTemplate) => {
    setViewing(picked);
    setView("page");
  };

  const pickTemplate = (picked: BotTemplate) => {
    setTemplate(picked);
    setName(picked.name);
    setShape(picked.shape);
    setColor(picked.color);
    setView("form");
  };

  const clearTemplate = () => {
    setTemplate(null);
    setName("");
    setShape("bean");
    setColor("blue");
  };

  const create = async () => {
    if (disabled) {
      return;
    }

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
      // The sheet closes, and the thread of the new bot opens over the bot list.
      router.back();
      router.push({ pathname: "/bots/[botId]", params: { botId: bot.id } });
    } finally {
      setCreating(false);
    }
  };

  if (view === "list") {
    return (
      <Sheet form>
        <SheetHeader left={<BackButton onPress={() => setView("form")} />}>
          <SheetTitle>Templates</SheetTitle>
        </SheetHeader>
        <TemplateList templates={TEMPLATES} onOpen={openTemplate} />
      </Sheet>
    );
  }

  if (view === "page" && viewing !== undefined) {
    return (
      <Sheet form>
        <SheetHeader
          left={<BackButton onPress={() => setView("list")} />}
          right={<SheetAction onPress={() => pickTemplate(viewing)}>Use template</SheetAction>}
        />
        <TemplatePage template={viewing} />
      </Sheet>
    );
  }

  return (
    <Sheet form>
      <SheetHeader
        left={
          <SheetControl
            onPress={() => setView("list")}
            // The pill is as high as the action at the other side of the header.
            className="h-11 flex-row items-center gap-1.5 pr-3 pl-2.5"
          >
            <Character shape="trio" color="purple" size={18} />
            <Text className="text-[15px] font-medium text-foreground">Templates</Text>
            {/* A narrow phone has no room for the chevron between the pill and the title. */}
            {width >= NARROW_WIDTH && <ChevronRight size={13} color={mutedForeground} />}
          </SheetControl>
        }
        right={
          <SheetAction disabled={disabled} onPress={() => void create()}>
            Create bot
          </SheetAction>
        }
      >
        <SheetTitle>New bot</SheetTitle>
      </SheetHeader>

      <SheetBody>
        <View>
          <View className="mb-[22px] h-20 items-center justify-end">
            <Character shape={shape} color={color} size={76} />
          </View>

          <TextInput
            value={name}
            onChangeText={setName}
            onSubmitEditing={() => void create()}
            placeholder="Name your bot"
            placeholderTextColor={mutedForeground}
            accessibilityLabel="Name"
            autoFocus
            selectTextOnFocus={template !== null}
            returnKeyType="done"
            className="h-11 rounded-xl bg-muted text-center text-[15px] text-foreground"
            // Android ignores the padding classes on a text field, so the padding is a style.
            style={{ paddingHorizontal: 12 }}
          />

          {template !== null && (
            <View className="mt-[7px] flex-row items-center justify-center gap-1.5">
              <Text className="text-[12.5px] text-muted-foreground">
                From the {template.name} template
              </Text>
              <Text className="text-[12.5px] text-muted-foreground">·</Text>
              <Pressable accessibilityRole="button" onPress={clearTemplate} hitSlop={10}>
                <Text className="text-[12.5px] text-muted-foreground underline">Clear</Text>
              </Pressable>
            </View>
          )}
        </View>

        <CharacterPicker
          color={color}
          shape={shape}
          onColorChange={setColor}
          onShapeChange={setShape}
        />

        <ProjectSelect
          client={client}
          projectId={projectId}
          onChange={(next) => {
            setProjectId(next);
            setChosenServer(undefined);
          }}
        />
        {serverList.length > 1 && (
          <ServerSelect
            serverKey={serverKey}
            choices={shownServers}
            missingNote={missingNote}
            folderOf={folderOf}
            onChange={setChosenServer}
          />
        )}
      </SheetBody>
    </Sheet>
  );
}
