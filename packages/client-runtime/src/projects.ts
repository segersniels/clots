import type { Project } from "@clots/contracts";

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
