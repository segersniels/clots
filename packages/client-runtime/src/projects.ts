import type { Project } from "@clots/contracts";

import type { AppServer, ProjectGroup } from "./servers.ts";

/** Tells the operator what happens to the bots and the folder of a project that they delete. */
export function describeProjectDelete(project: Project, botCount: number) {
  const bots =
    {
      0: "The project has no bots.",
      1: "Its bot moves to Personal and keeps its thread.",
    }[botCount] ?? `Its ${botCount} bots move to Personal and keep their threads.`;
  const folder = project.directory === null ? "" : " The folder on disk stays.";

  return `${bots}${folder} You cannot undo this.`;
}

/**
 * Gives a server's name for a sentence, or its address while it has none. "This device" is in
 * lowercase in the middle of a sentence.
 */
export const serverNameOf = (list: ReadonlyArray<AppServer>, key: string, inSentence = true) => {
  const name = list.find((server) => server.key === key)?.name ?? key;

  return inSentence && name === "This device" ? "this device" : name;
};

/** Joins names as a sentence does: "a", "a and b", "a, b and c". */
export const joinNames = (names: ReadonlyArray<string>) =>
  names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

/** Lists the servers of a group, without duplicates. */
export const projectServers = (project: ProjectGroup) => [
  ...new Set(project.members.map((member) => member.server)),
];

/** Lists the servers of a group that are not connected. A rename does not reach them. */
export const offlineProjectServers = (project: ProjectGroup, list: ReadonlyArray<AppServer>) =>
  projectServers(project).filter(
    (key) => list.find((server) => server.key === key)?.state !== "connected",
  );

/** The question that the apps ask before a rename that is not plain. */
export interface RenameConfirmation {
  readonly title: string;
  readonly description: string;
}

/** Builds the question for a rename while the servers in `offline` do not answer, so their project keeps the old name. */
export const describeOfflineRename = (
  project: ProjectGroup,
  list: ReadonlyArray<AppServer>,
  offline: ReadonlyArray<string>,
): RenameConfirmation => {
  const online = projectServers(project).filter((key) => !offline.includes(key));
  const onlineNames = joinNames(online.map((key) => serverNameOf(list, key)));
  const offlineNames = joinNames(offline.map((key) => serverNameOf(list, key, false)));

  return {
    title: `Rename ${project.name} on ${onlineNames} only?`,
    description: `${offlineNames} is offline. Its ${project.name} keeps the old name until you rename it there.`,
  };
};

/**
 * Builds the question for a rename to `name` that merges the group with a project on a linked
 * server. `joining` holds the servers of the projects that it merges with.
 */
export const describeMergeRename = (
  project: ProjectGroup,
  name: string,
  list: ReadonlyArray<AppServer>,
  joining: ReadonlyArray<string>,
): RenameConfirmation => {
  const linked = joinNames(
    [...new Set([...joining, ...projectServers(project)])].map((key) =>
      serverNameOf(list, key, false),
    ),
  );
  const joiningNames = joinNames([...new Set(joining)].map((key) => serverNameOf(list, key)));

  return {
    title: `Rename ${project.name} to ${name}?`,
    description: `${linked} are linked, so this project merges with ${name} on ${joiningNames}. Each bot stays on its own server.`,
  };
};
