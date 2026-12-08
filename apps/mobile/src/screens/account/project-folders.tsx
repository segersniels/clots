import {
  groupWithProject,
  hasErrorTag,
  projectFolders,
  type ProjectFolder,
} from "@clots/client-runtime";
import { useRef, useState } from "react";
import { View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { SheetClose } from "@/components/ui/sheet";
import { Text } from "@/components/ui/text";
import { useStore } from "@/hooks/use-store";
import type { Server } from "@/utils/server";
import { FolderField } from "@/screens/new-project/folder-field";

import { PageHeader } from "./page-header";

/**
 * Shows the folder of a project on each server that has it, and on each linked server that can get
 * it. A field saves when the operator submits it or leaves it: a server with the project changes its
 * folder, and a server without it gets the project in that folder.
 */
export function ProjectFolders({
  server: { client },
  projectId,
}: {
  server: Server;
  projectId: string;
}) {
  const insets = useSafeAreaInsets();
  const projects = useStore(client.projects);
  const list = useStore(client.list);
  // A group takes the id of its first server, so it changes when a server before it gets the project.
  const group = groupWithProject(projects, projectId);
  const [drafts, setDrafts] = useState<Readonly<Record<string, string>>>({});
  const [missingOn, setMissingOn] = useState<ReadonlyArray<string>>([]);
  // A submit also takes the focus away, so the blur must not save the same folder a second time.
  const saving = useRef(new Set<string>());

  // The project went away on another device, so the sheet has nothing to show.
  if (group === undefined) {
    return <SheetClose />;
  }

  const textOf = (folder: ProjectFolder) => drafts[folder.server.key] ?? folder.directory ?? "";

  const save = async (folder: ProjectFolder) => {
    const key = folder.server.key;
    const text = textOf(folder).trim();
    if (text === (folder.directory ?? "") || saving.current.has(key)) {
      return;
    }

    saving.current.add(key);

    try {
      await client.setProjectFolder(group.id, key, text);
      // The field follows the server again, which now has the new folder.
      setDrafts(({ [key]: _saved, ...others }) => others);
    } catch (error) {
      if (hasErrorTag(error, "ProjectDirectoryNotFound")) {
        setMissingOn((keys) => [...keys, key]);
      }
    }

    saving.current.delete(key);
  };

  return (
    <View>
      <PageHeader title={group.name} />
      <KeyboardAwareScrollView
        bottomOffset={16}
        keyboardShouldPersistTaps="handled"
        contentContainerClassName="gap-3 px-5 pt-5"
        contentContainerStyle={{ paddingBottom: insets.bottom + 16 }}
      >
        <Text className="-mb-1.5 px-1 text-[13px] text-muted-foreground">Folders</Text>
        {projectFolders(group, list).map((folder) => (
          <FolderField
            key={folder.server.key}
            serverName={folder.server.name}
            offline={folder.offline}
            disabled={folder.disabled}
            invalid={missingOn.includes(folder.server.key)}
            error={
              missingOn.includes(folder.server.key)
                ? `This directory does not exist on ${folder.server.name}.`
                : undefined
            }
            value={textOf(folder)}
            onChangeText={(text) => {
              setDrafts({ ...drafts, [folder.server.key]: text });
              setMissingOn(missingOn.filter((key) => key !== folder.server.key));
            }}
            onSubmitEditing={() => void save(folder)}
            onBlur={() => void save(folder)}
            placeholder={folder.state === "member" ? "No folder" : "Not on this server"}
            returnKeyType="done"
          />
        ))}
      </KeyboardAwareScrollView>
    </View>
  );
}
