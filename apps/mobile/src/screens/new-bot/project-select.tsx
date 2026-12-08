import { PERSONAL, type AppServer, type ClotsClient } from "@clots/client-runtime";
import { View } from "react-native";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useStore } from "@/hooks/use-store";
import { Text } from "@/components/ui/text";

/** Chooses where a bot works: Personal, or one of the projects. */
export function ProjectSelect({
  client,
  projectId,
  onChange,
}: {
  client: ClotsClient;
  projectId: string | null;
  onChange: (projectId: string | null) => void;
}) {
  const projects = useStore(client.projects);

  return (
    <View className="flex-row items-center justify-between gap-3">
      <Text className="px-1 text-base text-muted-foreground">Works in</Text>
      <Select
        value={projectId ?? PERSONAL}
        onValueChange={(value) => onChange(value === PERSONAL ? null : value)}
      >
        <SelectTrigger accessibilityLabel="Works in">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={PERSONAL}>Personal</SelectItem>
          {projects.map((project) => (
            <SelectItem key={project.id} value={project.id}>
              {project.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </View>
  );
}

/**
 * Chooses the server of a new bot or project. Only an app with more than one server shows it. A server
 * with a `missingNote` shows, but cannot be chosen, and the note says why after its name. The menu
 * shows the `folderOf` a server after its name.
 */
export function ServerSelect({
  serverKey,
  choices,
  missingNote,
  folderOf,
  onChange,
}: {
  serverKey: string;
  choices: ReadonlyArray<AppServer>;
  missingNote?: (server: AppServer) => string | undefined;
  folderOf?: (server: AppServer) => string | null;
  onChange: (serverKey: string) => void;
}) {
  return (
    <View className="flex-row items-center justify-between gap-3">
      <Text className="px-1 text-base text-muted-foreground">Server</Text>
      <Select value={serverKey} onValueChange={onChange}>
        <SelectTrigger accessibilityLabel="Server">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {choices.map((server) => {
            const note = missingNote?.(server) ?? folderOf?.(server) ?? null;

            // The Android menu has no subtitle, so the note shares the one line with the name.
            return (
              <SelectItem
                key={server.key}
                value={server.key}
                menuLabel={note === null ? server.name : `${server.name} · ${note}`}
                disabled={missingNote?.(server) !== undefined}
              >
                {server.name}
              </SelectItem>
            );
          })}
        </SelectContent>
      </Select>
    </View>
  );
}
