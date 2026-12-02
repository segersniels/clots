import type { AppServer, ClotsClient } from "@clots/client-runtime";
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

/** The picker value for a bot without a project. */
const PERSONAL = "personal";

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

/** Chooses the server of a new bot or project. Only an app with more than one server shows it. */
export function ServerSelect({
  serverKey,
  choices,
  onChange,
}: {
  serverKey: string;
  choices: ReadonlyArray<AppServer>;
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
          {choices.map((server) => (
            <SelectItem key={server.key} value={server.key}>
              {server.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </View>
  );
}
