import { hasErrorTag, serverNameOf, type ProjectCreateFailure } from "@clots/client-runtime";
import { Stack, useRouter } from "expo-router";
import { useState } from "react";
import { ScrollView, View } from "react-native";

import { Character } from "@/components/character";
import { Button } from "@/components/ui/button";
import { useCssVariable } from "@/hooks/use-css-variable";
import { useStore } from "@/hooks/use-store";
import type { Server } from "@/utils/server";

import { ServerSelect } from "../new-bot/project-select";
import { Text, TextInput } from "@/components/ui/text";

import { FolderField } from "./folder-field";

/**
 * Creates a project. The new project then shows in the bot list. With more than one connected
 * server, each server gets a folder field, and the project goes to each server with a folder.
 */
export function NewProject({ server: { client } }: { server: Server }) {
  const router = useRouter();
  const placeholder = useCssVariable("--muted-foreground");
  const [name, setName] = useState("");
  const [directory, setDirectory] = useState("");
  const [directoryMissing, setDirectoryMissing] = useState(false);
  const [createFailed, setCreateFailed] = useState(false);
  const [folders, setFolders] = useState<Readonly<Record<string, string>>>({});
  const [foldersMissingOn, setFoldersMissingOn] = useState<ReadonlyArray<string>>([]);
  const [creating, setCreating] = useState(false);
  const serverList = useStore(client.list);
  // Only a connected server can create the project, so the choice falls back to the first one, as in New bot.
  const serverChoices = serverList.filter((server) => server.state === "connected");
  const [chosenServer, setChosenServer] = useState<string>();
  const serverKey = serverChoices.some((server) => server.key === chosenServer)
    ? chosenServer
    : serverChoices[0]?.key;
  const chosenName = serverChoices.find((server) => server.key === serverKey)?.name;
  // One server needs no name: it is the server.
  const place = serverList.length > 1 && chosenName !== undefined ? chosenName : "the server";
  const disabled = creating || name.trim() === "" || serverKey === undefined;
  const hasFolders = serverChoices.length > 1;

  const create = async () => {
    if (disabled || serverKey === undefined) {
      return;
    }

    setCreating(true);
    setDirectoryMissing(false);
    setFoldersMissingOn([]);
    setCreateFailed(false);

    try {
      if (hasFolders) {
        const serverFolders = new Map(
          serverChoices.map((choice) => [choice.key, folders[choice.key] ?? ""]),
        );
        await client.createProjectOnServers(name.trim(), serverFolders);
      } else {
        const projectDirectory = directory.trim() === "" ? null : directory.trim();
        await client.createProject(name.trim(), projectDirectory, serverKey);
      }

      router.back();
    } catch (error) {
      if (hasFolders) {
        // Without folders, the create goes to one server and fails with that server's error, which names no server.
        const missingOn = (error as Partial<ProjectCreateFailure>).missingOn ?? [];
        setFoldersMissingOn(missingOn);
        setCreateFailed(missingOn.length === 0);
      } else if (hasErrorTag(error, "ProjectDirectoryNotFound")) {
        // The server rejects a directory that does not exist on the host.
        setDirectoryMissing(true);
      } else {
        setCreateFailed(true);
      }
    }

    setCreating(false);
  };

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      className="bg-background"
      contentContainerClassName="px-4 pb-6"
    >
      <Stack.Screen options={{ title: "New project" }} />

      {/* Three grey clots side by side: a group of bots, as a project is. */}
      <View className="mt-5 mb-[22px] h-20 flex-row items-end justify-center gap-1">
        <Character shape="drop" color="gray" size={36} />
        <Character shape="tumble" color="gray" size={50} />
        <Character shape="bean" color="gray" size={40} />
      </View>

      <TextInput
        value={name}
        onChangeText={setName}
        onSubmitEditing={() => void create()}
        placeholder="Name your project"
        placeholderTextColor={placeholder}
        accessibilityLabel="Name"
        autoFocus
        returnKeyType="done"
        className="h-11 rounded-xl bg-muted text-center text-[15px] text-foreground"
        // Android ignores the padding classes on a text field, so the padding is a style.
        style={{ paddingHorizontal: 12 }}
      />

      {hasFolders ? (
        <View className="mt-[22px]">
          <Text className="mb-1.5 px-1 text-[13px] text-muted-foreground">Folders</Text>
          <View className="gap-3">
            {serverChoices.map((choice) => (
              <FolderField
                key={choice.key}
                serverName={choice.name}
                value={folders[choice.key] ?? ""}
                onChangeText={(text) => {
                  setFolders({ ...folders, [choice.key]: text });
                  setFoldersMissingOn(foldersMissingOn.filter((key) => key !== choice.key));
                }}
                onSubmitEditing={() => void create()}
                placeholder="Not on this server"
                returnKeyType="done"
                invalid={foldersMissingOn.includes(choice.key)}
              />
            ))}
          </View>
          <View className="mt-[7px] gap-[7px]">
            <Text className="px-1 text-[12.5px] text-muted-foreground">
              Each server works in its own folder. Leave one empty to keep the project off it.
            </Text>
            {foldersMissingOn.map((key) => (
              <Text
                key={key}
                accessibilityRole="alert"
                className="px-1 text-[12.5px] text-destructive"
              >
                This directory does not exist on {serverNameOf(serverList, key)}.
              </Text>
            ))}
            {createFailed && (
              <Text accessibilityRole="alert" className="px-1 text-[12.5px] text-destructive">
                The server did not create this project. Try again.
              </Text>
            )}
          </View>
        </View>
      ) : (
        <View className="mt-[22px] gap-[7px]">
          <Text className="px-1 text-[13px] text-muted-foreground">Directory</Text>
          <TextInput
            value={directory}
            onChangeText={(text) => {
              setDirectory(text);
              setDirectoryMissing(false);
            }}
            onSubmitEditing={() => void create()}
            placeholder="~/code/my-project"
            placeholderTextColor={placeholder}
            accessibilityLabel="Directory"
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="done"
            className="h-11 rounded-xl bg-muted font-mono text-[13.5px] text-foreground"
            style={{ paddingHorizontal: 12 }}
          />
          <Text className="px-1 text-[12.5px] text-muted-foreground">
            Optional. A folder on {place}. The bots of this project work in it.
          </Text>
          {directoryMissing && (
            <Text accessibilityRole="alert" className="px-1 text-[12.5px] text-destructive">
              This directory does not exist on {place}.
            </Text>
          )}
          {createFailed && (
            <Text accessibilityRole="alert" className="px-1 text-[12.5px] text-destructive">
              The server did not create this project. Try again.
            </Text>
          )}
        </View>
      )}

      {!hasFolders && serverList.length > 1 && serverKey !== undefined && (
        <View className="mt-[22px]">
          <ServerSelect serverKey={serverKey} choices={serverChoices} onChange={setChosenServer} />
        </View>
      )}

      <View className="mt-[30px] gap-2">
        <Button disabled={disabled} onPress={() => void create()}>
          Create project
        </Button>
        {serverKey === undefined && (
          <Text className="px-1 text-center text-[12.5px] text-muted-foreground">
            No server is online. Create the project when one connects.
          </Text>
        )}
      </View>
    </ScrollView>
  );
}
