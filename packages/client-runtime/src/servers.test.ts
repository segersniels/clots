import type { BotId, BotSummary, Project, ServerInfo } from "@clots/contracts";
import { expect, jest, setSystemTime, test } from "bun:test";
import { Effect, Fiber, type Schedule } from "effect";

import { makeBackoff, retryDelayMs } from "./backoff.ts";

import { groupBots, PINNED } from "./bot-groups.ts";
import type { ClotsClient, ClotsClientOptions } from "./client.ts";
import {
  groupWithProject,
  projectFolders,
  projectLocations,
  projectServerLabel,
  makeServers,
  mergeServerViews,
  serverPairs,
  type AppServer,
  type ServerStorage,
  type ServerView,
} from "./servers.ts";
import { makeStore, type Store } from "./store.ts";

/** Builds a bot with only the fields that the merge reads. */
const bot = (id: string, projectId: string | null) =>
  ({ id: id as BotId, name: id, projectId }) as BotSummary;

const project = (id: string, name: string): Project => ({ id, name, directory: null });

/** Builds a server's view. `links` are the tailnet addresses of the servers it is linked with. */
const server = (
  name: string,
  projects: ReadonlyArray<Project>,
  bots: ReadonlyArray<BotSummary>,
  links: ReadonlyArray<string> = [],
  personalIndex = projects.length,
): ServerView => ({
  key: `https://${name}.ts.net`,
  name,
  tailnetUrl: `https://${name}.ts.net`,
  linkedUrls: links.map((link) => `https://${link}.ts.net`),
  bots,
  projects,
  personalIndex,
});

test("one server shows as today: its projects, its order and its bots", () => {
  const titus = server(
    "titus",
    [project("p1", "clots"), project("p2", "yapper")],
    [bot("b1", "p1"), bot("b2", null)],
    [],
    1,
  );
  const merged = mergeServerViews([titus]);

  expect(merged.projects.map((group) => [group.id, group.name])).toEqual([
    ["p1", "clots"],
    ["p2", "yapper"],
  ]);
  expect(merged.personalIndex).toBe(1);
  expect(merged.bots).toEqual(titus.bots);
});

test("linked servers merge a project with the same name into one group, in blocks per server", () => {
  const titus = server("titus", [project("t-clots", "clots")], [bot("t1", "t-clots")], ["mbp"]);
  const mbp = server("mbp", [project("m-clots", "clots")], [bot("m1", "m-clots")], ["titus"]);
  const merged = mergeServerViews([titus, mbp]);

  expect(merged.projects).toHaveLength(1);
  expect(merged.projects[0]!.id).toBe("t-clots");
  expect(merged.projects[0]!.members).toEqual([
    { server: titus.key, projectId: "t-clots", directory: null },
    { server: mbp.key, projectId: "m-clots", directory: null },
  ]);
  expect(merged.bots.map((each) => [each.id, each.projectId])).toEqual([
    ["t1", "t-clots"],
    ["m1", "t-clots"],
  ]);
  expect(merged.botServer.get("m1" as BotId)).toBe(mbp.key);
});

test("unlinked servers keep same-name projects apart", () => {
  const titus = server("titus", [project("t-clots", "clots"), project("t-site", "site")], []);
  const mbp = server("mbp", [project("m-clots", "clots"), project("m-ios", "ios")], []);
  const merged = mergeServerViews([titus, mbp]);

  expect(merged.projects.map((group) => group.id)).toEqual([
    "t-clots",
    "t-site",
    "m-clots",
    "m-ios",
  ]);
});

test("the groups follow the first server's order, then the other servers' groups, with Personal from the first server", () => {
  const titus = server("titus", [project("t-b", "b"), project("t-a", "a")], [], ["mbp"], 1);
  const mbp = server("mbp", [project("m-c", "c"), project("m-a", "a")], [], ["titus"], 0);
  const merged = mergeServerViews([titus, mbp]);

  expect(merged.projects.map((group) => group.name)).toEqual(["b", "a", "c"]);
  expect(merged.personalIndex).toBe(1);
});

test("a server linked with two others merges their groups through it", () => {
  const titus = server("titus", [project("t", "clots")], [], ["mbp"]);
  const mbp = server("mbp", [project("m", "clots")], [], ["titus", "spark"]);
  const spark = server("spark", [project("s", "clots")], [], ["mbp"]);
  const merged = mergeServerViews([titus, mbp, spark]);

  expect(merged.projects).toHaveLength(1);
  expect(merged.projects[0]!.members.map((member) => member.projectId)).toEqual(["t", "m", "s"]);
});

test("a group linked only through a later server keeps its first member's id, its bots and its place", () => {
  const a = server("a", [project("p-a", "clots")], [bot("a1", "p-a")]);
  const b = server("b", [project("p-b", "clots")], [bot("b1", "p-b")]);
  const c = server("c", [project("p-c", "clots")], [bot("c1", "p-c")], ["a", "b"]);

  const merged = mergeServerViews([a, b, c], { groups: ["p-a"], personalIndex: 1 });

  expect(merged.projects.map((group) => group.id)).toEqual(["p-a"]);
  expect(merged.bots.map((each) => each.projectId)).toEqual(["p-a", "p-a", "p-a"]);
  expect(merged.personalIndex).toBe(1);
});

test("a link that only one side reports still merges, so a half-done unlink does not split a group on one device only", () => {
  const titus = server("titus", [project("t", "clots")], [], ["mbp"]);
  const mbp = server("mbp", [project("m", "clots")], []);

  expect(mergeServerViews([titus, mbp]).projects).toHaveLength(1);
});

/** The calls that a fake client got, as `<server> <method> <arguments>`. */
const calls: Array<string> = [];

/** Builds a client that answers with fixed lists and records each call. */
const fakeClient = (
  origin: string,
  lists: {
    readonly info: ServerInfo | null;
    readonly bots?: ReadonlyArray<BotSummary>;
    readonly projects?: ReadonlyArray<Project>;
    readonly connected?: boolean;
    /** A connection that the test changes, such as a server that connects later. */
    readonly connection?: Store<"connected" | "connecting" | "disconnected">;
    /** A description that the test changes, such as a server whose tailnet address comes later. */
    readonly server?: Store<ServerInfo | null>;
    /** The calls that fail, as a slow server's call does. */
    readonly failing?: ReadonlyArray<string>;
    /** What a failing call rejects with. By default a timeout. */
    readonly failure?: unknown;
  },
): ClotsClient => {
  const fixed = <T>(value: T): Store<T> => ({ get: () => value, subscribe: () => () => {} });
  const stores: Partial<Record<keyof ClotsClient, unknown>> = {
    connection: lists.connection ?? fixed(lists.connected === false ? "disconnected" : "connected"),
    server: lists.server ?? fixed(lists.info),
    bots: fixed(lists.bots ?? []),
    projects: fixed(lists.projects ?? []),
    personalIndex: fixed(0),
  };

  return new Proxy({} as ClotsClient, {
    get: (_, name: string) =>
      name in stores
        ? stores[name as keyof ClotsClient]
        : (...args: ReadonlyArray<unknown>) => {
            calls.push(`${new URL(origin).hostname.split(".")[0]} ${name} ${JSON.stringify(args)}`);
            if (lists.failing?.includes(name)) {
              return Promise.reject(lists.failure ?? new Error("timeout"));
            }

            return Promise.resolve({ id: "new" });
          },
  });
};

/** Builds a storage in memory. */
const memoryStorage = (): ServerStorage => {
  const values = new Map<string, string>();

  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
};

const info = (name: string, links: ReadonlyArray<string> = []): ServerInfo => ({
  name,
  url: `https://${name}.ts.net`,
  links: links.map((link) => ({ url: `https://${link}.ts.net`, name: link, online: true })),
});

/** Makes the servers of an app on titus that added mbp before. */
const titusWithMbp = (
  mbpLists: Parameters<typeof fakeClient>[1],
  titusLinks: ReadonlyArray<string> = ["mbp"],
) => {
  const storage = memoryStorage();
  storage.setItem("clots.servers", JSON.stringify(["https://mbp.ts.net"]));
  calls.length = 0;

  return makeServers({
    primaryOrigin: "https://titus.ts.net",
    storage,
    connect: (origin) =>
      origin.includes("titus")
        ? fakeClient(origin, {
            info: info("titus", titusLinks),
            failing: ["linkServer"],
            bots: [bot("t1", "t-clots")],
            projects: [project("t-clots", "clots")],
          })
        : fakeClient(origin, mbpLists),
  });
};

test("a bot call goes to the bot's own server", () => {
  const servers = titusWithMbp({ info: info("mbp", ["titus"]), bots: [bot("m1", null)] });

  void servers.setBotPinned("m1" as BotId, true);
  void servers.setBotPinned("t1" as BotId, true);

  void servers.setBotMuted("m1" as BotId, true);

  expect(calls).toEqual([
    'mbp setBotPinned ["m1",true]',
    'titus setBotPinned ["t1",true]',
    'mbp setBotMuted ["m1",true]',
  ]);
  expect(servers.serverOfBot("m1" as BotId)?.name).toBe("mbp");
});

test("a new bot in a merged group gets the project id of the chosen server", () => {
  const servers = titusWithMbp({
    info: info("mbp", ["titus"]),
    projects: [project("m-clots", "clots")],
  });
  const fields = { name: "QA", instructions: "", color: "blue", shape: "drop" } as const;

  void servers.createBot({ ...fields, projectId: "t-clots" }, "https://mbp.ts.net");
  void servers.createBot({ ...fields, projectId: "t-clots" });

  expect(calls.map((call) => call.split(" ").slice(0, 2).join(" "))).toEqual([
    "mbp createBot",
    "titus createBot",
  ]);
  expect(calls[0]).toContain('"projectId":"m-clots"');
  expect(calls[1]).toContain('"projectId":"t-clots"');
});

test("a rename goes to every online server of the group, and a move maps the group to the bot's server", () => {
  const servers = titusWithMbp({
    info: info("mbp", ["titus"]),
    bots: [bot("m1", null)],
    projects: [project("m-clots", "clots")],
  });

  void servers.renameProject("t-clots", "clots-ios");
  void servers.setBotProject("m1" as BotId, "t-clots");

  expect(calls).toEqual([
    'titus renameProject ["t-clots","clots-ios"]',
    'mbp renameProject ["m-clots","clots-ios"]',
    'mbp setBotProject ["m1","m-clots"]',
  ]);
});

test("a read of a bot on a lost server does not fail, and a read on a connected server still can", async () => {
  const servers = titusWithMbp({
    info: info("mbp"),
    bots: [bot("m1", null)],
    connected: false,
    failing: ["setBotUnread"],
  });

  await servers.readBot("m1" as BotId);

  const failing = titusWithMbp({
    info: info("mbp"),
    bots: [bot("m1", null)],
    failing: ["setBotUnread"],
  });

  await expect(failing.readBot("m1" as BotId)).rejects.toThrow("timeout");
});

test("a lost server shows reconnecting, and cannot connect only after 20 seconds", () => {
  const start = Date.now();
  const servers = titusWithMbp({ info: null, connected: false });
  const stateAt = (ms: number) => {
    setSystemTime(new Date(start + ms));

    return servers.list.get().map((server) => server.state);
  };

  try {
    expect(stateAt(0)).toEqual(["connected", "reconnecting"]);
    expect(stateAt(19_000)).toEqual(["connected", "reconnecting"]);
    expect(stateAt(20_000)).toEqual(["connected", "cannot_connect"]);
  } finally {
    setSystemTime();
  }
});

test("an added server's bots look offline until its first connect, and keep the grace after a drop", () => {
  const start = Date.now();
  const connection = makeStore<"connected" | "connecting" | "disconnected">("connecting");
  const servers = titusWithMbp({ info: info("mbp"), connection });
  const mbpAt = (ms: number) => {
    setSystemTime(new Date(start + ms));
    const mbp = servers.list.get()[1];

    return [mbp?.state, mbp?.live];
  };

  try {
    expect(mbpAt(0)).toEqual(["connecting", false]);
    connection.set(() => "disconnected");
    expect(mbpAt(10_000)).toEqual(["reconnecting", false]);
    connection.set(() => "connected");
    expect(mbpAt(11_000)).toEqual(["connected", true]);
    connection.set(() => "disconnected");
    expect(mbpAt(12_000)).toEqual(["reconnecting", true]);
    expect(mbpAt(32_000)[1]).toBe(false);
    expect(servers.list.get()[0]?.live).toBe(true);
  } finally {
    setSystemTime();
  }
});

test("a hidden server leaves this device's list, and the page's server cannot be hidden", async () => {
  const servers = titusWithMbp({ info: info("mbp") });

  servers.hide("https://titus.ts.net");
  servers.hide("https://mbp.ts.net");
  await new Promise((resolve) => setTimeout(resolve, 0));

  expect(servers.list.get().map((server) => server.name)).toEqual(["titus"]);
  expect(calls).toEqual(["mbp dispose []"]);
});

test("a rename to the name of a project on a linked server says that the groups merge", () => {
  const servers = titusWithMbp({
    info: info("mbp", ["titus"]),
    projects: [project("m-ios", "clots-ios")],
  });

  expect(servers.mergesWith("t-clots", "clots-ios")).toEqual([
    { server: "https://mbp.ts.net", projectId: "m-ios", directory: null },
  ]);
  expect(servers.mergesWith("t-clots", "other")).toEqual([]);
});

test("a link call that fails while the server still keeps the link counts as linked", async () => {
  const linked = titusWithMbp({ info: info("mbp", ["titus"]) });
  const unlinked = titusWithMbp({ info: info("mbp") }, []);

  await linked.link("https://titus.ts.net", "https://mbp.ts.net");
  const failure = await unlinked
    .link("https://titus.ts.net", "https://mbp.ts.net")
    .catch((error) => error);

  expect(failure).toEqual({ reason: "unreachable", server: "https://mbp.ts.net" });
});

test("a link waits for a server's tailnet address after a restart, and fails as not exposed only after the offline grace", async () => {
  const { url: _, ...withoutUrl } = info("mbp", ["titus"]);
  const late = makeStore<ServerInfo | null>(withoutUrl);
  const lateServers = titusWithMbp({ info: null, server: late });
  const neverServers = titusWithMbp({ info: withoutUrl });

  jest.useFakeTimers();
  const lateLink = lateServers.link("https://mbp.ts.net", "https://titus.ts.net");
  const neverLink = neverServers
    .link("https://mbp.ts.net", "https://titus.ts.net")
    .catch((error) => error);
  jest.advanceTimersByTime(10_000);
  late.set(() => info("mbp", ["titus"]));
  jest.advanceTimersByTime(10_000);
  jest.useRealTimers();

  await lateLink;
  expect(await neverLink).toEqual({ reason: "not_exposed", server: "https://mbp.ts.net" });
});

test("an added server that becomes the first server leaves the added list", () => {
  const storage = memoryStorage();
  storage.setItem("clots.servers", JSON.stringify(["https://mbp.ts.net", "https://pi.ts.net"]));

  makeServers({
    primaryOrigin: "https://mbp.ts.net",
    storage,
    connect: (origin) =>
      fakeClient(origin, { info: info(new URL(origin).hostname.split(".")[0]!) }),
  });

  expect(JSON.parse(storage.getItem("clots.servers")!)).toEqual(["https://pi.ts.net"]);
});

/** Builds a server of the app's list with only the fields that the pairs read. */
const appServer = (name: string, links: ReadonlyArray<string> = []): AppServer => ({
  key: `https://${name}.ts.net`,
  name,
  state: "connected",
  live: true,
  primary: false,
  info: null,
  url: `https://${name}.ts.net`,
  linkedUrls: links.map((link) => `https://${link}.ts.net`),
});

test("each pair of servers shows once, linked when one side lists the other, then the links to servers this device does not show", () => {
  const pairs = serverPairs([
    appServer("mbp", ["titus"]),
    appServer("titus", ["pi"]),
    appServer("yapper"),
  ]);

  expect(pairs.map((pair) => [pair.a.name, pair.b.name, pair.linkedBy?.key ?? null])).toEqual([
    ["mbp", "titus", "https://mbp.ts.net"],
    ["mbp", "yapper", null],
    ["titus", "yapper", null],
    ["titus", "pi.ts.net", "https://titus.ts.net"],
  ]);
});

test("a new server links with every connected server, and the failed links come back", async () => {
  const servers = titusWithMbp({ info: info("mbp", ["titus"]) }, []);

  const failures = await servers.linkWithOthers("https://mbp.ts.net");

  expect(calls.filter((call) => call.includes("linkServer"))).toEqual([
    'mbp linkServer ["https://titus.ts.net"]',
  ]);
  expect(failures).toEqual([]);
});

test("this device's order wins, a group it does not know goes to the end, and Personal keeps its place", () => {
  const titus = server(
    "titus",
    [project("t-a", "a"), project("t-b", "b"), project("t-c", "c")],
    [],
  );
  const order = { groups: ["t-c", "gone", "t-a"], personalIndex: 2 };

  const merged = mergeServerViews([titus], order);

  expect(merged.projects.map((group) => group.id)).toEqual(["t-c", "t-a", "t-b"]);
  expect(merged.personalIndex).toBe(1);
});

test("a reorder stays on this device: no server gets a call, and the order survives a restart", async () => {
  const storage = memoryStorage();
  const connect = (origin: string) =>
    fakeClient(origin, {
      info: info("titus"),
      projects: [project("t-a", "a"), project("t-b", "b")],
    });
  const servers = makeServers({ primaryOrigin: "https://titus.ts.net", storage, connect });
  calls.length = 0;

  await servers.reorderProjects(["t-b", "t-a"], 0);
  const restarted = makeServers({ primaryOrigin: "https://titus.ts.net", storage, connect });

  expect(calls.filter((call) => call.includes("reorderProjects"))).toEqual([]);
  expect(servers.projects.get().map((group) => group.id)).toEqual(["t-b", "t-a"]);
  expect(restarted.projects.get().map((group) => group.id)).toEqual(["t-b", "t-a"]);
  expect(restarted.personalIndex.get()).toBe(0);
});

test("a device without its own order shows the servers' order, so nothing moves on the first start", () => {
  const titus = server("titus", [project("t-b", "b"), project("t-a", "a")], [], [], 1);

  const merged = mergeServerViews([titus]);

  expect(merged.projects.map((group) => group.id)).toEqual(["t-b", "t-a"]);
  expect(merged.personalIndex).toBe(1);
});

/** Types bot ids for the tests. */
const botIds = (...ids: Array<string>) => ids as Array<BotId>;

/** Makes the servers of an app on titus that added mbp before, each with two bots in a linked "clots" project. */
const linkedPair = (storage: ServerStorage, pinned = false) => {
  storage.setItem("clots.servers", JSON.stringify(["https://mbp.ts.net"]));
  const botsOf = (prefix: string) =>
    [`${prefix}1`, `${prefix}2`].map((id) => ({ ...bot(id, `${prefix}-clots`), pinned }));

  return makeServers({
    primaryOrigin: "https://titus.ts.net",
    storage,
    connect: (origin) => {
      const name = origin.includes("titus") ? "titus" : "mbp";
      const prefix = name === "titus" ? "t" : "m";

      return fakeClient(origin, {
        info: info(name, [name === "titus" ? "mbp" : "titus"]),
        bots: botsOf(prefix),
        projects: [project(`${prefix}-clots`, "clots")],
      });
    },
  });
};

test("a bot dragged between the bots of another server holds, calls no server, and survives a restart", async () => {
  const storage = memoryStorage();
  const servers = linkedPair(storage);
  const groupOf = (each: typeof servers) =>
    groupBots(each.bots.get(), each.projects.get())["t-clots"];
  calls.length = 0;

  expect(groupOf(servers)).toEqual(botIds("t1", "t2", "m1", "m2"));

  await servers.reorderBots(botIds("m1", "t1", "m2", "t2"));
  const restarted = linkedPair(storage);

  expect(calls.filter((call) => call.includes("reorderBots"))).toEqual([]);
  expect(groupOf(servers)).toEqual(botIds("m1", "t1", "m2", "t2"));
  expect(groupOf(restarted)).toEqual(botIds("m1", "t1", "m2", "t2"));
});

test("bots that this device's order does not know go to the end of their group", () => {
  const titus = server("titus", [project("t-a", "a")], [bot("t1", "t-a"), bot("t2", "t-a")]);
  const mbp = server("mbp", [], [bot("m1", null), bot("m2", null)]);

  const merged = mergeServerViews([titus, mbp], null, botIds("m2", "gone", "t2"));
  const groups = groupBots(merged.bots, merged.projects);

  expect(groups["t-a"]).toEqual(botIds("t2", "t1"));
  expect(groups.personal).toEqual(botIds("m2", "m1"));
});

test("the pinned bots of two servers mix in this device's order", async () => {
  const servers = linkedPair(memoryStorage(), true);
  const pinnedOf = () => groupBots(servers.bots.get(), servers.projects.get())[PINNED];

  await servers.reorderBots(botIds("t2", "m1", "t1", "m2"));

  expect(pinnedOf()).toEqual(botIds("t2", "m1", "t1", "m2"));
});

/** Adds a server to an app on titus, and gives the failure. The added server answers with `lists`. */
const failedAdd = (
  address: string,
  lists: Parameters<typeof fakeClient>[1],
  primaryOrigin = "https://titus.ts.net",
) => {
  const servers = makeServers({
    primaryOrigin,
    storage: memoryStorage(),
    connect: (origin) =>
      origin === primaryOrigin
        ? fakeClient(origin, { info: info("titus") })
        : fakeClient(origin, lists),
  });

  return servers.add(address).then(
    () => "added",
    (failure: unknown) => failure,
  );
};

test("adding a server that does not answer, or answers without describing itself, fails with the reason", async () => {
  jest.useFakeTimers();
  const unreachable = failedAdd("https://pi.ts.net", { info: null, connected: false });
  const outdated = failedAdd("https://old.ts.net", { info: null });
  jest.advanceTimersByTime(8000);
  jest.useRealTimers();

  expect(await unreachable).toBe("unreachable");
  expect(await outdated).toBe("outdated");
});

test("adding a server that the list holds already, at another address or as this device, fails as a duplicate", async () => {
  const sameServer = await failedAdd("https://titus-alias.ts.net", { info: info("titus") });
  const thisDevice = await failedAdd(
    "https://titus.ts.net",
    { info: info("titus") },
    "http://127.0.0.1:4587",
  );

  expect([sameServer, thisDevice]).toEqual(["duplicate", "duplicate"]);
});

test("the push token reaches every server, an offline one when it connects, and an offline one does not fail it", async () => {
  const mbpConnection = makeStore<"connected" | "connecting" | "disconnected">("disconnected");
  const storage = memoryStorage();
  storage.setItem("clots.servers", JSON.stringify(["https://mbp.ts.net"]));
  calls.length = 0;
  const servers = makeServers({
    primaryOrigin: "https://titus.ts.net",
    storage,
    connect: (origin) =>
      origin.includes("titus")
        ? fakeClient(origin, { info: info("titus") })
        : fakeClient(origin, {
            info: info("mbp"),
            connection: mbpConnection,
            failing: ["registerPushDevice"],
          }),
  });
  const stop = servers.list.subscribe(() => {});

  await servers.registerPushDevice("token");
  const beforeConnect = calls.filter((call) => call.includes("PushDevice"));
  mbpConnection.set(() => "connected");
  const afterConnect = calls.filter((call) => call.includes("PushDevice"));
  await servers.unregisterPushDevice("token");
  stop();

  expect(beforeConnect).toEqual([
    'titus registerPushDevice ["token"]',
    'mbp registerPushDevice ["token"]',
  ]);
  expect(afterConnect.slice(2)).toEqual(['mbp registerPushDevice ["token"]']);
  expect(calls.filter((call) => call.includes("unregisterPushDevice"))).toEqual([
    'titus unregisterPushDevice ["token"]',
    'mbp unregisterPushDevice ["token"]',
  ]);
});

test("a hidden server leaves the list at once, and only a connected one is asked to stop the notifications first", async () => {
  const storage = memoryStorage();
  storage.setItem("clots.servers", JSON.stringify(["https://mbp.ts.net", "https://pi.ts.net"]));
  const servers = makeServers({
    primaryOrigin: "https://titus.ts.net",
    storage,
    connect: (origin) =>
      fakeClient(origin, {
        info: info(new URL(origin).hostname.split(".")[0]!),
        connected: !origin.includes("pi"),
      }),
  });
  await servers.registerPushDevice("token");
  calls.length = 0;

  servers.hide("https://mbp.ts.net");
  servers.hide("https://pi.ts.net");
  const listed = servers.list.get().map((server) => server.name);
  await new Promise((resolve) => setTimeout(resolve, 0));

  expect(listed).toEqual(["titus"]);
  expect(calls).toEqual(['mbp unregisterPushDevice ["token"]', "pi dispose []", "mbp dispose []"]);
});

test("only a project on one server that is not this device names its server", () => {
  const mbp = server(
    "mbp",
    [project("m-site", "site"), project("m-notes", "notes")],
    [],
    ["titus"],
  );
  const titus = server(
    "titus",
    [project("t-clots", "clots"), project("t-site", "site")],
    [],
    ["mbp", "yapper"],
  );
  const yapper = server(
    "yapper",
    [project("y-clots", "clots"), project("y-blog", "blog")],
    [],
    ["titus"],
  );
  const list = [appServer("mbp"), appServer("titus"), appServer("yapper")];
  const merged = mergeServerViews([mbp, titus, yapper]);
  const labelOf = (name: string) =>
    projectServerLabel(
      merged.projects.find((group) => group.name === name)!,
      list,
    );

  expect(labelOf("notes")).toBeNull();
  expect(labelOf("site")).toBeNull();
  expect(labelOf("clots")).toBeNull();
  expect(labelOf("blog")).toBe("yapper");
});

test("each of two unlinked same-name projects follows the same rule as any other project", () => {
  const mbp = server("mbp", [project("m-clots", "clots")], []);
  const titus = server("titus", [project("t-clots", "clots")], []);
  const merged = mergeServerViews([mbp, titus]);
  const labels = merged.projects.map((group) =>
    projectServerLabel(group, [appServer("mbp"), appServer("titus")]),
  );

  expect(labels).toEqual([null, "titus"]);
});

test("a project lists each of its servers with its directory there, with a home directory as ~", () => {
  const mbp = server(
    "mbp",
    [{ id: "m-clots", name: "clots", directory: "/Users/n/clots" }],
    [],
    ["titus"],
  );
  const titus = server("titus", [project("t-clots", "clots")], [], ["mbp", "pi", "box"]);
  const pi = server("pi", [{ id: "p-clots", name: "clots", directory: "/home/pi" }], [], ["titus"]);
  const box = server(
    "box",
    [{ id: "b-clots", name: "clots", directory: "/srv/clots" }],
    [],
    ["titus"],
  );
  const merged = mergeServerViews([mbp, titus, pi, box]);
  const list = [appServer("mbp"), appServer("titus"), appServer("pi"), appServer("box")];

  expect(projectLocations(merged.projects[0]!, list)).toEqual([
    { server: "mbp", directory: "~/clots" },
    { server: "titus", directory: null },
    { server: "pi", directory: "~" },
    { server: "box", directory: "/srv/clots" },
  ]);
});

test("Personal takes its place from the first server that has projects, not from this device without any", () => {
  const thisDevice = server("mbp", [], [], ["titus"], 0);
  const titus = server("titus", [project("t-a", "a"), project("t-b", "b")], [], ["mbp"], 2);

  expect(mergeServerViews([thisDevice, titus]).personalIndex).toBe(2);
});

/** Retries a connection that always fails with `policy`, and counts the tries. */
const countTries = (policy: Schedule.Schedule<unknown, never>) => {
  let tries = 0;
  const fiber = Effect.runFork(
    Effect.sync(() => {
      tries += 1;
    }).pipe(Effect.andThen(Effect.fail("unreachable" as never)), Effect.retry(policy)),
  );

  return { tries: () => tries, stop: () => Effect.runPromise(Fiber.interrupt(fiber)) };
};

/** Waits for timers and fibers to run. */
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test("a server that does not answer waits twice as long after each failure, up to five minutes", () => {
  expect([0, 1, 2, 3].map((failures) => retryDelayMs(failures, 1))).toEqual([
    1000, 2000, 4000, 8000,
  ]);
  expect(retryDelayMs(0, 0)).toBe(500);
  expect(retryDelayMs(20, 1)).toBe(300_000);
});

test("a wake ends the wait and starts the waits over", async () => {
  const backoff = makeBackoff(() => 1);
  const connection = countTries(backoff.policy);
  await pause(50);
  expect(connection.tries()).toBe(1);

  backoff.wake();
  await pause(50);
  expect(connection.tries()).toBe(2);

  // The wait after a wake starts at one second again, not at two.
  await pause(1100);
  expect(connection.tries()).toBe(3);
  await connection.stop();
});

test("only the added servers get the backoff, and a wake tries the ones that are not connected", async () => {
  const storage = memoryStorage();
  storage.setItem("clots.servers", JSON.stringify(["https://mbp.ts.net", "https://dgx.ts.net"]));
  const policies = new Map<string, ClotsClientOptions["retryPolicy"]>();
  const servers = makeServers({
    primaryOrigin: "https://titus.ts.net",
    storage,
    connect: (origin, clientOptions) => {
      const name = new URL(origin).hostname.split(".")[0]!;
      policies.set(name, clientOptions?.retryPolicy);

      return fakeClient(origin, { info: info(name), connected: name !== "mbp" });
    },
  });

  expect(policies.get("titus")).toBeUndefined();
  const asleep = countTries(policies.get("mbp")!);
  const connected = countTries(policies.get("dgx")!);
  await pause(50);

  servers.wake();
  await pause(50);
  expect(asleep.tries()).toBe(2);
  expect(connected.tries()).toBe(1);
  await Promise.all([asleep.stop(), connected.stop()]);
});

test("a project's folders list its servers in the app's order, and linked servers without it as candidates", () => {
  const titus = server(
    "titus",
    [{ id: "t-clots", name: "clots", directory: "/home/n/src/clots" }],
    [],
    ["mbp"],
  );
  const mbp = server("mbp", [project("m-clots", "clots")], [], ["titus", "spark"]);
  const merged = mergeServerViews([titus, mbp]);
  const newer = { ...info("x"), setsProjectDirectory: true };
  const list: Array<AppServer> = [
    { ...appServer("titus", ["mbp"]), info: newer },
    { ...appServer("mbp", ["titus", "spark"]), info: newer },
    // Linked only through mbp, so it is a candidate too.
    appServer("spark", ["mbp"]),
    { ...appServer("pi", ["titus"]), state: "offline" },
    appServer("box"),
  ];

  const folders = projectFolders(merged.projects[0]!, list).map((folder) => ({
    ...folder,
    server: folder.server.name,
  }));

  expect(folders).toEqual([
    { server: "titus", state: "member", directory: "~/src/clots", offline: false, disabled: false },
    { server: "mbp", state: "member", directory: null, offline: false, disabled: false },
    { server: "spark", state: "candidate", directory: null, offline: false, disabled: false },
  ]);
});

test("a member's folder is disabled while its server is offline or older than SetProjectDirectory", () => {
  const titus = server("titus", [project("t-clots", "clots")], [], ["mbp"]);
  const mbp = server("mbp", [project("m-clots", "clots")], [], ["titus"]);
  const merged = mergeServerViews([titus, mbp]);
  const list: Array<AppServer> = [
    appServer("titus", ["mbp"]),
    {
      ...appServer("mbp", ["titus"]),
      state: "offline",
      info: { ...info("mbp"), setsProjectDirectory: true },
    },
  ];

  const folders = projectFolders(merged.projects[0]!, list).map(({ offline, disabled }) => ({
    offline,
    disabled,
  }));

  expect(folders).toEqual([
    { offline: false, disabled: true },
    { offline: true, disabled: true },
  ]);
});

test("a folder saves as a directory change on a member, and as a new project on a candidate", async () => {
  const servers = titusWithMbp({ info: info("mbp", ["titus"]) });

  await servers.setProjectFolder("t-clots", "https://titus.ts.net", " ~/src/clots ");
  await servers.setProjectFolder("t-clots", "https://titus.ts.net", "");
  await servers.setProjectFolder("t-clots", "https://mbp.ts.net", "");
  await servers.setProjectFolder("t-clots", "https://mbp.ts.net", "~/clots");

  expect(calls).toEqual([
    'titus setProjectDirectory ["t-clots","~/src/clots"]',
    'titus setProjectDirectory ["t-clots",null]',
    'mbp createProject ["clots","~/clots"]',
  ]);
});

test("a create on several servers deletes only the projects it made when one server refuses its folder", async () => {
  const servers = titusWithMbp({
    info: info("mbp", ["titus"]),
    failing: ["createProject"],
    failure: { _tag: "ProjectDirectoryNotFound", directory: "/nope" },
  });
  const folders = new Map([
    ["https://titus.ts.net", "~/site"],
    ["https://mbp.ts.net", "~/nope"],
  ]);

  const failure = await servers.createProjectOnServers("site", folders).catch((error) => error);

  expect(failure).toEqual({ missingOn: ["https://mbp.ts.net"] });
  expect(calls).toEqual([
    'titus createProject ["site","~/site"]',
    'mbp createProject ["site","~/nope"]',
    'titus deleteProject ["new"]',
  ]);
});

test("a create without any folder makes the project on this device without one", async () => {
  const servers = titusWithMbp({ info: info("mbp", ["titus"]) });

  await servers.createProjectOnServers("site", new Map([["https://mbp.ts.net", " "]]));

  expect(calls).toEqual(['titus createProject ["site",null]']);
});

test("a group stays found by the id it had after a project joins on an earlier server and takes the group id", () => {
  const titus = server("titus", [], [], ["mbp"]);
  const mbp = server("mbp", [project("m-clots", "clots")], [], ["titus"]);
  const before = mergeServerViews([titus, mbp]).projects;
  const after = mergeServerViews([
    { ...titus, projects: [project("t-clots", "clots")] },
    mbp,
  ]).projects;

  expect(before[0]!.id).toBe("m-clots");
  expect(after[0]!.id).toBe("t-clots");
  expect(groupWithProject(after, "m-clots")?.id).toBe("t-clots");
});

test("ensureConnected forwards hiddenMs to every server client and seedThread targets the bot's server", () => {
  const servers = titusWithMbp({ info: info("mbp"), bots: [bot("m1", null)], connected: false });

  servers.ensureConnected(5_000);
  servers.seedThread("m1" as BotId, [], 1_000);

  expect(calls).toEqual([
    "titus ensureConnected [5000]",
    "mbp ensureConnected [5000]",
    'mbp seedThread ["m1",[],1000]',
  ]);
});
