import { expect, test } from "bun:test";

import {
  describeMergeRename,
  describeOfflineRename,
  joinNames,
  offlineProjectServers,
} from "./projects.ts";
import type { AppServer, ProjectGroup } from "./servers.ts";

/** Builds a server with only the fields that the rename texts read. */
const server = (key: string, name: string, state: AppServer["state"] = "connected") =>
  ({ key, name, state }) as AppServer;

/** Builds a group named Site with a project on each of the servers. */
const group = (...serverKeys: ReadonlyArray<string>) =>
  ({
    name: "Site",
    members: serverKeys.map((key) => ({ server: key })),
  }) as unknown as ProjectGroup;

const list = [server("local", "This device"), server("mini", "Mini", "offline")];

test("names join as a sentence does", () => {
  expect(joinNames([])).toBe("");
  expect(joinNames(["a"])).toBe("a");
  expect(joinNames(["a", "b"])).toBe("a and b");
  expect(joinNames(["a", "b", "c"])).toBe("a, b and c");
});

test("a rename with an offline server asks for the online servers only", () => {
  const project = group("local", "mini", "mini");
  const offline = offlineProjectServers(project, list);

  expect(offline).toEqual(["mini"]);
  expect(describeOfflineRename(project, list, offline)).toEqual({
    title: "Rename Site on this device only?",
    description: "Mini is offline. Its Site keeps the old name until you rename it there.",
  });
});

test("a rename that merges names each linked server once, and an unknown server by its key", () => {
  expect(describeMergeRename(group("local"), "Launch", list, ["mini", "mini", "gone"])).toEqual({
    title: "Rename Site to Launch?",
    description:
      "Mini, gone and This device are linked, so this project merges with Launch on Mini and gone. Each bot stays on its own server.",
  });
});
