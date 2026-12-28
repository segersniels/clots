import {
  OFFLINE_AFTER_MS,
  connectionPhase,
  normalizeServerUrl,
  type BotId,
  type ConnectionPhase,
  type LinkFailed,
  type BotSummary,
  type Project,
  type Schedule,
  type ServerInfo,
  type ServerLink,
} from "@clots/contracts";

import { makeBackoff, type Backoff } from "./backoff.ts";
import { hasErrorTag } from "./errors.ts";
import { makeClotsClient, type ClotsClient, type ClotsClientOptions } from "./client.ts";
import type { Store } from "./store.ts";

/** What the app knows about one server of its list: live, or remembered while it is offline. */
export interface ServerView {
  /** The address that the app connects to. It identifies the server in the app. */
  readonly key: string;
  readonly name: string;
  /** The server's normalized tailnet address, which other servers know it by. */
  readonly tailnetUrl: string | undefined;
  /** The tailnet addresses of the servers that it is linked with. */
  readonly linkedUrls: ReadonlyArray<string>;
  readonly bots: ReadonlyArray<BotSummary>;
  readonly projects: ReadonlyArray<Project>;
  readonly personalIndex: number;
}

/** One project of a server in a group. */
export interface ProjectMember {
  readonly server: string;
  readonly projectId: string;
  /** The project's directory on that server, or null when it has none. */
  readonly directory: string | null;
}

/**
 * A sidebar group: the projects with one name on servers that are linked. Its id is the id of the
 * project on the first of its servers, so a group on one server keeps the id of its project.
 */
export interface ProjectGroup extends Project {
  readonly members: ReadonlyArray<ProjectMember>;
}

/** The sidebar of all servers: the groups, the place of Personal, and the bots with the group as their project. */
export interface MergedView {
  readonly projects: ReadonlyArray<ProjectGroup>;
  readonly personalIndex: number;
  readonly bots: ReadonlyArray<BotSummary>;
  readonly botServer: ReadonlyMap<BotId, string>;
}

/** The order of the project groups on one device: the group ids, and how many groups come before Personal. */
export interface ProjectOrder {
  readonly groups: ReadonlyArray<string>;
  readonly personalIndex: number;
}

/** Checks whether two servers are linked. One side is enough, so a half-done unlink does not split a group on one device only. */
const areLinked = (
  a: Pick<ServerView, "tailnetUrl" | "linkedUrls">,
  b: Pick<ServerView, "tailnetUrl" | "linkedUrls">,
) =>
  (b.tailnetUrl !== undefined && a.linkedUrls.includes(b.tailnetUrl)) ||
  (a.tailnetUrl !== undefined && b.linkedUrls.includes(a.tailnetUrl));

/**
 * Merges the servers of the app into one sidebar. Projects with the same name merge when their servers
 * are linked, also through a third server. The groups follow `projectOrder`, this device's order, with
 * the groups it does not know at the end. Without it, they follow the first server's order, then the
 * groups that only the other servers have. The bots follow `botOrder`, this device's order, with the
 * bots it does not know at the end of their group. Without it, the bots of a group come in blocks per server.
 */
export const mergeServerViews = (
  servers: ReadonlyArray<ServerView>,
  projectOrder: ProjectOrder | null = null,
  botOrder: ReadonlyArray<BotId> | null = null,
): MergedView => {
  const members = servers.flatMap((server) =>
    server.projects.map((project) => ({ server, project })),
  );

  // Each project starts as its own group. Same-name projects of linked servers join one group.
  const groupOf = new Map(members.map((member) => [member.project.id, member.project.id]));
  const rootOf = (projectId: string): string => {
    // A bot can name a project that its server's list does not hold yet; it stays in its own group.
    const parent = groupOf.get(projectId) ?? projectId;

    return parent === projectId ? projectId : rootOf(parent);
  };

  const indexOf = new Map(members.map((member, index) => [member.project.id, index]));
  for (const [index, a] of members.entries()) {
    for (const b of members.slice(index + 1)) {
      if (
        a.server !== b.server &&
        a.project.name === b.project.name &&
        areLinked(a.server, b.server)
      ) {
        // The earlier member's root stays, because the group takes the id of its first member.
        const [kept, joined] = [rootOf(a.project.id), rootOf(b.project.id)].sort(
          (x, y) => indexOf.get(x)! - indexOf.get(y)!,
        );
        groupOf.set(joined!, kept!);
      }
    }
  }

  const groups = new Map<string, Array<(typeof members)[number]>>();
  for (const member of members) {
    const root = rootOf(member.project.id);
    groups.set(root, [...(groups.get(root) ?? []), member]);
  }

  // A server without projects has no place for Personal among them, so the first server that has projects decides.
  const first = servers.find((server) => server.projects.length > 0);
  let personalIndex = 0;
  const order: Array<string> = [];
  for (const { server, project } of members) {
    const root = rootOf(project.id);
    if (!order.includes(root)) {
      order.push(root);
    }

    // Personal sits where the first server puts it, among the groups of that server.
    if (server === first && server.projects.indexOf(project) < server.personalIndex) {
      personalIndex = order.length;
    }
  }

  // This device's order wins. Groups that it does not know yet, such as a new project, go to the end.
  if (projectOrder !== null) {
    const known = projectOrder.groups.filter((group) => order.includes(group));
    personalIndex = projectOrder.groups
      .slice(0, projectOrder.personalIndex)
      .filter((group) => order.includes(group)).length;
    order.splice(0, order.length, ...known, ...order.filter((group) => !known.includes(group)));
  }

  const projects = order.map((root): ProjectGroup => {
    const [head, ...rest] = groups.get(root)!;

    return {
      ...head!.project,
      members: [head!, ...rest].map((member) => ({
        server: member.server.key,
        projectId: member.project.id,
        directory: member.project.directory,
      })),
    };
  });

  const botServer = new Map<BotId, string>();
  const serverBots = servers.flatMap((server) =>
    server.bots.map((bot) => {
      botServer.set(bot.id, server.key);
      if (bot.projectId === null) {
        return bot;
      }

      const group = rootOf(bot.projectId);

      return group === bot.projectId ? bot : { ...bot, projectId: group };
    }),
  );

  // A group shows its bots in the order of this device. The sort is stable, so unknown bots keep the servers' order.
  const rankOf = new Map(botOrder?.map((botId, index) => [botId, index]));
  const unknownRank = rankOf.size;
  const bots =
    botOrder === null
      ? serverBots
      : [...serverBots].sort(
          (a, b) => (rankOf.get(a.id) ?? unknownRank) - (rankOf.get(b.id) ?? unknownRank),
        );

  return { projects, personalIndex, bots, botServer };
};

/** The state of a server in the app's list. `offline` and `cannot_connect` follow 20 seconds without a connection. */
export type ServerState = ConnectionPhase | "cannot_connect";

/** A server of the app's list, as Settings and the sidebar show it. */
export interface AppServer {
  readonly key: string;
  /** The name to show: "This device" for the desktop app's own server, else the name that the server reports. */
  readonly name: string;
  readonly state: ServerState;
  /**
   * Its bots show as live. A server that has not connected since the app started shows its bots as
   * offline until its first connect. A server that dropped keeps them live for the 20 seconds of grace.
   */
  readonly live: boolean;
  /** The page's own server, which the app cannot hide. */
  readonly primary: boolean;
  readonly info: ServerInfo | null;
  /** The tailnet address, also the last known one while the server is offline. */
  readonly url: string | undefined;
  /** The tailnet addresses of the servers that it is linked with, also the last known ones while it is offline. */
  readonly linkedUrls: ReadonlyArray<string>;
}

/** A server that a server of this app is linked with, but this device does not show. */
export interface UnknownServer {
  readonly url: string;
  readonly name: string;
}

/** Two servers whose bots can work together, as the "Bots work together" list shows them. */
export interface ServerPair {
  readonly a: AppServer;
  readonly b: AppServer | UnknownServer;
  /** The server that lists the link and the address it lists, which an unlink goes to. `null` while not linked. */
  readonly linkedBy: { readonly key: string; readonly url: string } | null;
}

/** Checks whether a pair's server is a server of this app, and not one that only the other server knows. */
export const isAppServer = (server: ServerPair["b"]): server is AppServer => "key" in server;

/** Finds the link that `from` lists to `to`. */
const linkBetween = (from: AppServer, to: AppServer) =>
  to.url !== undefined && from.linkedUrls.includes(to.url) ? { key: from.key, url: to.url } : null;

/**
 * Lists each pair of servers of this app once, in the list's order, then the links to servers that
 * this device does not show. One side that lists the link is enough, as for the merged groups.
 */
export const serverPairs = (list: ReadonlyArray<AppServer>): ReadonlyArray<ServerPair> => {
  const pairs: Array<ServerPair> = [];
  list.forEach((a, index) => {
    for (const b of list.slice(index + 1)) {
      pairs.push({ a, b, linkedBy: linkBetween(a, b) ?? linkBetween(b, a) });
    }
  });

  const shown = new Set(list.map((server) => server.url));
  for (const a of list) {
    for (const url of a.linkedUrls.filter((each) => !shown.has(each))) {
      const name =
        a.info?.links.find((link) => link.url === url)?.name ?? url.replace(/^https?:\/\//, "");
      pairs.push({ a, b: { url, name }, linkedBy: { key: a.key, url } });
    }
  }

  return pairs;
};

/** Reduces an address such as `https://clots.example.ts.net/` to its host, for a field or an error message. */
export const hostOf = (address: string) => address.replace(/^https?:\/\//, "").replace(/\/.*$/, "");

/** Why adding a server failed. `duplicate` is a server that the list holds already, at another address. */
export type AddServerFailure = "unreachable" | "outdated" | "duplicate";

/** Builds the line that the apps show when adding the server at `address` failed. */
export const addFailureText = (failure: AddServerFailure, address: string) => {
  if (failure === "outdated") {
    return `Update ${address.trim()} first. It is older than this app.`;
  }

  if (failure === "duplicate") {
    return "This server is in the list already.";
  }

  return "clots did not answer at this address.";
};

/** Why linking two servers failed, and which server is at fault. */
export interface LinkFailure {
  readonly reason: LinkFailed["reason"];
  /** The server that is not on the tailnet for `not_exposed`, else the server that the link asked. */
  readonly server: string;
  /** How long the server waited, for `no_answer`. */
  readonly seconds?: number;
  /** The server that answered at the address, for `other_server`. */
  readonly answeredAs?: string;
}

/** Builds the line that the apps show when a link from one server to another failed. `nameOf` names a server of the list. */
export const linkFailureText = (
  failure: LinkFailure,
  fromKey: string,
  toKey: string,
  nameOf: (key: string) => string,
) => {
  const from = nameOf(fromKey);
  const to = nameOf(toKey);

  switch (failure.reason) {
    case "not_exposed": {
      const other = nameOf(failure.server === fromKey ? toKey : fromKey);
      const exposed = nameOf(failure.server);

      return `${exposed} is not exposed over Tailscale, so ${other} cannot reach it. Turn on Expose over Tailscale on ${exposed}, then try again.`;
    }

    case "no_answer":
      return `${to} did not answer ${from} within ${failure.seconds ?? 10} seconds.`;

    case "other_server":
      return `The address of ${to} answered as another server, ${failure.answeredAs ?? "unknown"}.`;

    case "same_server":
      return `${from} and ${to} are the same server.`;

    case "unreachable":
      // A failed probe and a failed answer from the other side both end here, so the text names no direction.
      return `${from} could not link with ${to}.`;
  }
};

/** One server of a project, as its hover and its menu list it. */
export interface ProjectLocation {
  readonly server: string;
  readonly directory: string | null;
}

/** Finds a home directory at the start of a path on Linux or macOS. */
const HOME_DIRECTORY = /^\/(?:home|Users)\/[^/]+(?=\/|$)/;

/**
 * Lists the servers of a project, each with the project's directory on it. A home directory shows as
 * `~`, so a path fits in the hover and in the menu of a phone.
 */
export const projectLocations = (
  group: ProjectGroup,
  list: ReadonlyArray<AppServer>,
): ReadonlyArray<ProjectLocation> =>
  group.members.map((member) => ({
    server: list.find((server) => server.key === member.server)?.name ?? member.server,
    directory: member.directory?.replace(HOME_DIRECTORY, "~") ?? null,
  }));

/**
 * Names the server of a project that lives on one server only, when that server is not this device.
 * This device is the first server of the list: the desktop app's own server, the page's server on
 * the web, or the first server of the phone on mobile. A project on several servers has no label, because its hover lists them.
 */
export const projectServerLabel = (
  group: ProjectGroup,
  list: ReadonlyArray<AppServer>,
): string | null => {
  const [only, ...others] = new Set(group.members.map((member) => member.server));
  if (only === undefined || others.length > 0 || only === list[0]?.key) {
    return null;
  }

  return list.find((server) => server.key === only)?.name ?? only;
};

/** One server of a project's Folders: a server that has the project, or a linked one that can get it. */
export interface ProjectFolder {
  readonly server: AppServer;
  /** `member` has the project. `candidate` is a connected server linked to a member that does not have it yet. */
  readonly state: "member" | "candidate";
  /** The project's directory on the server, with a home directory shown as `~`, or null. */
  readonly directory: string | null;
  readonly offline: boolean;
  /** The folder cannot change: the server is offline, or it is older than `SetProjectDirectory`. */
  readonly disabled: boolean;
}

/**
 * Finds the group that holds the project with this id. A group's id is the id of one of its
 * projects, and it changes when a project joins on an earlier server, so a page that keeps the id it
 * opened with still finds its group, also after a rename.
 */
export const groupWithProject = (groups: ReadonlyArray<ProjectGroup>, projectId: string) =>
  groups.find((group) => group.members.some((member) => member.projectId === projectId));

/** Gives the parts of an app server that tell which servers it is linked with. */
const linkEnds = (server: AppServer) => ({
  tailnetUrl: server.url,
  linkedUrls: server.linkedUrls,
});

/**
 * Lists the Folders of a group in the order of the app's servers: its member servers, and the
 * connected servers that are linked to a member, also through a third server, as candidates.
 */
export const projectFolders = (
  group: ProjectGroup,
  list: ReadonlyArray<AppServer>,
): ReadonlyArray<ProjectFolder> => {
  const reached = list.filter((server) =>
    group.members.some((member) => member.server === server.key),
  );

  // The list grows while the loop runs, so a server reached through a third one is checked too.
  for (const from of reached) {
    reached.push(
      ...list.filter(
        (server) => !reached.includes(server) && areLinked(linkEnds(from), linkEnds(server)),
      ),
    );
  }

  return list.flatMap((server): ReadonlyArray<ProjectFolder> => {
    const member = group.members.find((each) => each.server === server.key);
    const offline = server.state !== "connected";
    if (member !== undefined) {
      const directory = member.directory?.replace(HOME_DIRECTORY, "~") ?? null;
      const disabled = offline || server.info?.setsProjectDirectory !== true;

      return [{ server, state: "member", directory, offline, disabled }];
    }

    // An offline server cannot create the project, so it is no candidate.
    if (offline || !reached.includes(server)) {
      return [];
    }

    return [{ server, state: "candidate", directory: null, offline, disabled: false }];
  });
};

/**
 * Why a create on several servers failed. `missingOn` holds the servers that do not have their
 * folder. When it is empty, a server failed for another reason. No server keeps the project.
 */
export interface ProjectCreateFailure {
  readonly missingOn: ReadonlyArray<string>;
}

/** The part of `localStorage` that the server list uses. Mobile passes its own. */
export interface ServerStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** The app's servers behind one client: each bot call goes to the bot's own server. */
export interface Servers extends ClotsClient {
  /** The servers of this app: the page's own server first, then the added ones in the order they were added. */
  readonly list: Store<ReadonlyArray<AppServer>>;
  /** Holds the sidebar groups of all servers, each with the projects that it merges. */
  readonly projects: Store<ReadonlyArray<ProjectGroup>>;
  /** Gives the server that a bot runs on, or undefined for a bot that no server of this app has. */
  serverOfBot(botId: BotId): AppServer | undefined;
  clientOf(key: string): ClotsClient;
  /** Gives the address of a bot's server, for its attachments, its files and its browser stream. The page's own server gives "", a relative address. */
  originOf(botId: BotId): string;
  /** Lists the servers whose projects a group would merge with after a rename to `name`, because their servers are linked. */
  mergesWith(groupId: string, name: string): ReadonlyArray<ProjectMember>;
  /** Checks whether a bot can move into a group: the group must have a project on the bot's server. Personal always can. */
  canMoveTo(botId: BotId, groupId: string | null): boolean;
  /** Adds a server to this app only. It links nothing. Resolves with the servers that it is linked with and this app does not show yet. */
  add(address: string): Promise<ReadonlyArray<ServerLink>>;
  /** Hides a server on this device at once. Its links stay. A connected server stops sending this device's notifications. */
  hide(key: string): void;
  /**
   * Tries the added servers that are not connected again now, and starts their waits over. The app
   * calls it when the operator comes back to it, or asks for a new try.
   */
  wake(): void;
  /** Links two servers of this app. Rejects with a `LinkFailure`. */
  link(fromKey: string, toKey: string): Promise<void>;
  /** Links a server with every other server of this app that is connected. Resolves with the links that failed. */
  linkWithOthers(
    key: string,
  ): Promise<ReadonlyArray<{ readonly toKey: string; readonly failure: LinkFailure }>>;
  /** Unlinks a server from the server with the tailnet address `url`. */
  unlink(key: string, url: string): Promise<{ readonly bothSides: boolean }>;
  /** Creates a bot on a server; by default the first server of its project's group, or the page's server. */
  createBot(
    bot: Parameters<ClotsClient["createBot"]>[0],
    serverKey?: string,
  ): ReturnType<ClotsClient["createBot"]>;
  /** Creates a project on a server, by default the page's server. */
  createProject(name: string, directory: string | null, serverKey?: string): Promise<Project>;
  /** Changes the directory of a project on a server, by default the page's server. */
  setProjectDirectory(
    projectId: string,
    directory: string | null,
    serverKey?: string,
  ): Promise<void>;
  /**
   * Creates a project with one name on each server that has a folder in `folders`, keyed by server.
   * Without any folder, it creates the project on the page's server without one. When a server
   * refuses, the others delete the project that this call made, and it rejects with a `ProjectCreateFailure`.
   */
  createProjectOnServers(name: string, folders: ReadonlyMap<string, string>): Promise<void>;
  /**
   * Saves the folder of a group on one server. A member changes its directory, and an empty folder
   * clears it. A candidate with a folder gets the project; without one, nothing changes.
   * Rejects with `ProjectDirectoryNotFound`.
   */
  setProjectFolder(groupId: string, serverKey: string, folder: string): Promise<void>;
  /** Renames a group on each of its online servers. */
  renameProject(groupId: string, name: string): Promise<void>;
  /** Deletes a group from the given servers, by default from all of its servers. */
  deleteProject(groupId: string, serverKeys?: ReadonlyArray<string>): Promise<void>;
  /**
   * Marks the open bot read. A server that is not connected cannot take the mark, so the bot stays
   * unread there, and only a failure of a connected server rejects.
   */
  readBot(botId: BotId): Promise<void>;
}

/** The storage key of this device's order of the project groups, and of Personal's place among them. */
const PROJECT_ORDER_KEY = "clots.projectOrder";

/** The storage key of this device's order of the bots. One list holds every group, the pinned bots too. */
const BOT_ORDER_KEY = "clots.botOrder";

/** The storage key of the servers that the operator added on this device. */
const ADDED_SERVERS_KEY = "clots.servers";

/** The storage key of a server's last lists, which show while it is offline. */
const rememberedKey = (key: string) => `clots.server.${key}`;

/** How long an added server may take to describe itself. */
const ADD_TIMEOUT_MS = 8000;

/** Gives the lists of a client that a server's view reads, to tell whether they came. */
const listsOf = (client: ClotsClient) => [client.bots.get(), client.projects.get()];

/** Reads a stored value, or the fallback when it is missing or does not parse. */
const readStored = <T>(storage: ServerStorage, key: string, fallback: T): T => {
  try {
    const stored = storage.getItem(key);

    return stored === null ? fallback : (JSON.parse(stored) as T);
  } catch {
    return fallback;
  }
};

/** How long a hidden server gets to take this device's push token out before its connection closes. */
const UNREGISTER_WAIT_MS = 3000;

/** How long a failed link waits for the server's link list to show the link anyway. The server sends the list each second. */
const LINK_CHECK_MS = 3000;

/** Waits for a store to hold a value that passes the check, and gives up after `timeoutMs`. */
const waitForStore = <T>(store: Store<T>, check: (value: T) => boolean, timeoutMs: number) =>
  new Promise<boolean>((resolve) => {
    const finish = (passed: boolean) => {
      clearTimeout(timer);
      stop();
      resolve(passed);
    };
    const timer = setTimeout(() => finish(false), timeoutMs);
    const stop = store.subscribe(() => {
      if (check(store.get())) {
        finish(true);
      }
    });

    if (check(store.get())) {
      finish(true);
    }
  });

/**
 * Makes the app's servers: the page's own server and the servers that the operator added on this device.
 * `primaryName` names the page's server, such as "This device" in the desktop app.
 */
export const makeServers = (options: {
  readonly primaryOrigin: string;
  readonly primaryName?: string;
  readonly storage: ServerStorage;
  readonly connect?: (origin: string, clientOptions?: ClotsClientOptions) => ClotsClient;
}): Servers => {
  const { storage, primaryName } = options;
  const connect = options.connect ?? makeClotsClient;
  const primaryKey = normalizeServerUrl(options.primaryOrigin);

  /** The backoff of each added server, and the end of its reset. The page's own server keeps the default retry. */
  const backoffs = new Map<string, { readonly backoff: Backoff; readonly stopReset: () => void }>();

  /**
   * Connects to an added server with a retry that waits longer after each failure. A server that
   * sleeps or is off the tailnet would otherwise get a new socket every few seconds without end.
   */
  const connectAdded = (key: string) => {
    const backoff = makeBackoff();
    const client = connect(key, { retryPolicy: backoff.policy });

    // A connection that worked starts the waits over, so a later drop gets its next try soon.
    const stopReset = client.connection.subscribe(() => {
      if (client.connection.get() === "connected") {
        backoff.reset();
      }
    });
    backoffs.set(key, { backoff, stopReset });

    return client;
  };

  /** Stops following the connection of an added server that leaves the list. */
  const dropBackoff = (key: string) => {
    backoffs.get(key)?.stopReset();
    backoffs.delete(key);
  };

  const clients = new Map<string, ClotsClient>([[primaryKey, connect(options.primaryOrigin)]]);
  for (const key of readStored<ReadonlyArray<string>>(storage, ADDED_SERVERS_KEY, [])) {
    if (!clients.has(key)) {
      clients.set(key, connectAdded(key));
    }
  }

  const primary = clients.get(primaryKey)!;
  const keys = () => [...clients.keys()];
  const clientOf = (key: string) => clients.get(key) ?? primary;

  /** The last lists of each server, kept while it is offline and across restarts. */
  const remembered = new Map<string, Omit<ServerView, "key">>(
    keys().flatMap((key) => {
      const view = readStored<Omit<ServerView, "key"> | null>(storage, rememberedKey(key), null);

      return view === null ? [] : [[key, view]];
    }),
  );

  /** The lists of each client before its streams answered, so an empty list that has not come yet is not taken as empty. */
  const firstLists = new Map(keys().map((key) => [key, listsOf(clientOf(key))]));

  /** Checks whether a server's bots and projects came since its client started. */
  const hasLists = (key: string) => {
    const first = firstLists.get(key);

    return (
      first === undefined || listsOf(clientOf(key)).every((list, index) => list !== first[index])
    );
  };

  const viewOf = (key: string): ServerView => {
    const client = clientOf(key);
    const info = client.server.get();
    const last = remembered.get(key);
    if ((client.connection.get() !== "connected" || !hasLists(key)) && last !== undefined) {
      return { key, ...last };
    }

    return {
      key,
      name: info?.name ?? last?.name ?? new URL(key).hostname,
      tailnetUrl: info?.url ?? last?.tailnetUrl,
      linkedUrls: info?.links.map((link) => link.url) ?? last?.linkedUrls ?? [],
      bots: client.bots.get(),
      projects: client.projects.get(),
      personalIndex: client.personalIndex.get(),
    };
  };

  /** When each server lost its connection or failed its first attempt. */
  const lostAt = new Map<string, number>();
  /** The servers that were connected at the last look, so a server that connects gets this device's push token. */
  const connectedKeys = new Set<string>();
  /** The servers that connected since the app started. */
  const connectedOnce = new Set<string>();
  /** This device's push token, after the app registered it. */
  let pushToken: string | null = null;
  let offlineTimer: ReturnType<typeof setTimeout> | undefined;

  /** Notes when each server lost its connection, and looks again when the next lost server turns offline. */
  const trackLost = () => {
    const now = Date.now();
    for (const key of keys()) {
      const connection = clientOf(key).connection.get();
      if (connection !== "connected") {
        connectedKeys.delete(key);
        if (connection === "disconnected" && !lostAt.has(key)) {
          lostAt.set(key, now);
        }

        continue;
      }

      // A server that connects, also one that was offline when the app registered, gets this device's push token.
      if (!connectedKeys.has(key) && pushToken !== null) {
        clientOf(key)
          .registerPushDevice(pushToken)
          .catch(() => {});
      }

      connectedKeys.add(key);
      connectedOnce.add(key);
      lostAt.delete(key);
    }

    const turnsOffline = [...lostAt.values()]
      .map((since) => since + OFFLINE_AFTER_MS)
      .filter((at) => at > now);
    clearTimeout(offlineTimer);
    if (turnsOffline.length > 0) {
      offlineTimer = setTimeout(refresh, Math.min(...turnsOffline) - now);
    }
  };

  const stateOf = (key: string): ServerState => {
    const connected = clientOf(key).connection.get() === "connected";
    const phase = connectionPhase(connected, lostAt.get(key) ?? null, Date.now());
    if (phase !== "offline") {
      return phase;
    }

    return remembered.has(key) ? "offline" : "cannot_connect";
  };

  /** Checks whether a server's bots show as live. Its remembered bots must not look live while it may be away. */
  const isLive = (key: string, state: ServerState) => {
    if (state === "connected") {
      return true;
    }

    if (state === "offline" || state === "cannot_connect") {
      return false;
    }

    // A server that dropped keeps its bots live for the grace. One that never answered does not.
    return connectedOnce.has(key);
  };

  const appServerOf = (key: string): AppServer => {
    const info = clientOf(key).server.get();
    const view = viewOf(key);
    const state = stateOf(key);

    return {
      key,
      name:
        key === primaryKey && primaryName !== undefined
          ? primaryName
          : (info?.name ?? remembered.get(key)?.name ?? new URL(key).hostname),
      state,
      live: isLive(key, state),
      primary: key === primaryKey,
      info,
      url: view.tailnetUrl,
      linkedUrls: view.linkedUrls,
    };
  };

  /** The values of each server that its remembered lists were written from. */
  const rememberedFrom = new Map<string, ReadonlyArray<unknown>>();

  /** Keeps a connected server's lists, so they show after a restart while it is offline. */
  const remember = (key: string) => {
    const client = clientOf(key);
    if (client.connection.get() !== "connected" || !hasLists(key)) {
      return;
    }

    // Only a server whose own lists changed is written again.
    const from = [client.server.get(), ...listsOf(client), client.personalIndex.get()];
    const last = rememberedFrom.get(key);
    if (last !== undefined && from.every((value, index) => value === last[index])) {
      return;
    }

    rememberedFrom.set(key, from);
    const { key: _, ...view } = viewOf(key);
    remembered.set(key, view);
    try {
      storage.setItem(rememberedKey(key), JSON.stringify(view));
    } catch {
      // A full or blocked storage only loses the offline list.
    }
  };

  /** The source values that the merged state was built from, so it is built again only after a change. */
  let inputs: ReadonlyArray<unknown> = [];
  /** This device's order of the groups. A device without one shows the order of the servers. */
  let projectOrder = readStored<ProjectOrder | null>(storage, PROJECT_ORDER_KEY, null);
  /** This device's order of the bots. A device without one shows the order of the servers. */
  let botOrder = readStored<ReadonlyArray<BotId> | null>(storage, BOT_ORDER_KEY, null);
  let merged = mergeServerViews([]);
  let servers: ReadonlyArray<AppServer> = [];
  const listeners = new Set<() => void>();
  let stopSources: (() => void) | undefined;

  /** Builds the merged state again when a source changed. React needs the same value while nothing changed. */
  const update = () => {
    trackLost();
    const next = keys().flatMap((key) => {
      const client = clientOf(key);

      return [
        key,
        client.connection.get(),
        stateOf(key),
        client.server.get(),
        client.bots.get(),
        client.projects.get(),
        client.personalIndex.get(),
      ];
    });

    if (next.length === inputs.length && next.every((value, index) => value === inputs[index])) {
      return false;
    }

    inputs = next;
    for (const key of keys()) {
      remember(key);
    }

    merged = mergeServerViews(keys().map(viewOf), projectOrder, botOrder);
    servers = keys().map(appServerOf);

    return true;
  };

  const refresh = () => {
    if (!update()) {
      return;
    }

    for (const listener of listeners) {
      listener();
    }
  };

  /** Follows every store that the merged view reads, on every server of the list. */
  const followSources = () => {
    stopSources?.();
    const stops = [...clients.values()].flatMap((client) => [
      client.connection.subscribe(refresh),
      client.server.subscribe(refresh),
      client.bots.subscribe(refresh),
      client.projects.subscribe(refresh),
    ]);
    stopSources = () => {
      for (const stop of stops) {
        stop();
      }
    };
  };

  /** Makes a store that reads the merged state. The sources run while one of these stores has a listener. */
  const mergedStore = <T>(read: () => T): Store<T> => ({
    get: () => {
      update();

      return read();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      if (listeners.size === 1) {
        followSources();
        refresh();
      }

      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) {
          stopSources?.();
          stopSources = undefined;
        }
      };
    },
  });

  const saveAdded = () => {
    try {
      storage.setItem(
        ADDED_SERVERS_KEY,
        JSON.stringify(keys().filter((key) => key !== primaryKey)),
      );
    } catch {
      // A full or blocked storage keeps the list until the app restarts.
    }
  };

  // An added server that is now the first server, after the first one was removed, leaves the added list.
  saveAdded();

  const changeList = () => {
    saveAdded();
    inputs = [];
    if (listeners.size > 0) {
      followSources();
    }

    refresh();
  };

  /** Reads the merged state as it is now, also while no view follows it. */
  const current = () => {
    update();

    return merged;
  };

  const groupById = (groupId: string) => current().projects.find((group) => group.id === groupId);

  /** Gives the server of a bot. A bot that no list holds yet goes to the page's server. */
  const keyOfBot = (botId: BotId) => current().botServer.get(botId) ?? primaryKey;
  const forBot = (botId: BotId) => clientOf(keyOfBot(botId));

  /** Maps a group id to the id of its project on one server. */
  const projectOn = (groupId: string | null, key: string) =>
    groupId === null
      ? null
      : (groupById(groupId)?.members.find((member) => member.server === key)?.projectId ?? groupId);

  /** Each routine belongs to the server of the bot whose routines listed it. */
  const scheduleServers = new Map<string, string>();
  const scheduleStores = new Map<BotId, Store<ReadonlyArray<Schedule> | null>>();

  /** Links two servers of this app. A failed call that still stored the link on both sides counts as linked. */
  const link = async (fromKey: string, toKey: string) => {
    /** Checks whether a server reports its tailnet address. One that just started reports it only once Tailscale is up, so it gets the offline grace. */
    const hasUrl = (info: ServerInfo | null) => info?.url !== undefined;
    await Promise.all([
      waitForStore(clientOf(fromKey).server, hasUrl, OFFLINE_AFTER_MS),
      waitForStore(clientOf(toKey).server, hasUrl, OFFLINE_AFTER_MS),
    ]);

    const from = clientOf(fromKey).server.get();
    const to = clientOf(toKey).server.get();
    if (from?.url === undefined) {
      throw { reason: "not_exposed", server: fromKey } satisfies LinkFailure;
    }

    if (to?.url === undefined) {
      throw { reason: "not_exposed", server: toKey } satisfies LinkFailure;
    }

    const waitForStoredLink = () =>
      waitForStore(
        clientOf(fromKey).server,
        (info) => info?.links.some((link) => link.url === to.url) === true,
        LINK_CHECK_MS,
      );

    try {
      await clientOf(fromKey).linkServer(to.url);

      // The pair's switch shows the link from the server's list, so the link ends once the list holds it, and the switch does not flip back for a moment.
      await waitForStoredLink();
    } catch (error) {
      // A slow answer can fail the call while both servers still keep the link, so the stored link decides.
      const stored = await waitForStoredLink();

      if (stored) {
        return;
      }

      const { reason = "unreachable", seconds, answeredAs } = error as Partial<LinkFailed>;

      throw {
        reason,
        server: reason === "not_exposed" ? fromKey : toKey,
        ...(seconds === undefined ? {} : { seconds }),
        ...(answeredAs === undefined ? {} : { answeredAs }),
      } satisfies LinkFailure;
    }
  };

  return {
    list: mergedStore(() => servers),
    bots: mergedStore(() => merged.bots),
    projects: mergedStore(() => merged.projects),
    personalIndex: mergedStore(() => merged.personalIndex),
    connection: primary.connection,
    server: primary.server,
    remoteAccess: primary.remoteAccess,

    serverOfBot: (botId) => {
      const key = current().botServer.get(botId);

      return key === undefined ? undefined : appServerOf(key);
    },
    clientOf,

    originOf: (botId) => {
      const key = keyOfBot(botId);

      return key === primaryKey ? "" : key;
    },

    mergesWith: (groupId, name) => {
      const group = groupById(groupId);
      if (group === undefined) {
        return [];
      }

      const isMember = (key: string, projectId: string) =>
        group.members.some((member) => member.server === key && member.projectId === projectId);
      const renamed = keys().map((key) => {
        const view = viewOf(key);

        return {
          ...view,
          projects: view.projects.map((project) =>
            isMember(key, project.id) ? { ...project, name } : project,
          ),
        };
      });
      const after = mergeServerViews(renamed).projects.find((each) =>
        each.members.some((member) => isMember(member.server, member.projectId)),
      );

      return (after?.members ?? []).filter((member) => !isMember(member.server, member.projectId));
    },

    canMoveTo: (botId, groupId) => {
      const key = keyOfBot(botId);
      const group = groupId === null ? undefined : groupById(groupId);

      return group === undefined || group.members.some((member) => member.server === key);
    },

    add: async (address) => {
      const key = normalizeServerUrl(address);
      if (clients.has(key)) {
        return [];
      }

      const client = connectAdded(key);
      const first = listsOf(client);
      const described = await waitForStore(client.server, (info) => info !== null, ADD_TIMEOUT_MS);
      if (!described) {
        const failure: AddServerFailure =
          client.connection.get() === "connected" ? "outdated" : "unreachable";
        dropBackoff(key);
        void client.dispose();

        throw failure;
      }

      // The same server at another address, such as this device's own tailnet address, would show each bot twice.
      const url = client.server.get()!.url;
      if (url !== undefined && keys().some((each) => viewOf(each).tailnetUrl === url)) {
        dropBackoff(key);
        void client.dispose();

        throw "duplicate" satisfies AddServerFailure;
      }

      firstLists.set(key, first);
      clients.set(key, client);
      changeList();
      const known = new Set(keys().map((each) => clientOf(each).server.get()?.url));

      return client.server.get()!.links.filter((link) => !known.has(link.url));
    },

    hide: (key) => {
      const client = clients.get(key);
      if (key === primaryKey || client === undefined) {
        return;
      }

      clients.delete(key);
      dropBackoff(key);
      remembered.delete(key);
      connectedKeys.delete(key);
      firstLists.delete(key);
      rememberedFrom.delete(key);
      scheduleStores.clear();
      for (const [scheduleId, server] of scheduleServers) {
        if (server === key) {
          scheduleServers.delete(scheduleId);
        }
      }

      try {
        storage.removeItem(rememberedKey(key));
      } catch {
        // A blocked storage keeps the offline list of the server, which nothing reads after the hide.
      }

      changeList();

      // The server stops notifying this device. An offline server would never answer, so only a connected one is asked, and the connection closes after its answer or a short wait.
      const unregistered =
        pushToken !== null && client.connection.get() === "connected"
          ? client.unregisterPushDevice(pushToken).catch(() => {})
          : undefined;
      void Promise.race([
        unregistered,
        new Promise((resolve) => setTimeout(resolve, UNREGISTER_WAIT_MS)),
      ]).then(() => client.dispose());
    },

    link,

    linkWithOthers: async (key) => {
      const others = keys().filter((other) => other !== key && stateOf(other) === "connected");
      const results = await Promise.allSettled(others.map((other) => link(key, other)));

      return results.flatMap((result, index) =>
        result.status === "rejected"
          ? [{ toKey: others[index]!, failure: result.reason as LinkFailure }]
          : [],
      );
    },

    unlink: (key, url) => clientOf(key).unlinkServer(url),

    thread: (botId) => forBot(botId).thread(botId),
    seedThread: (botId, cached, cachedAt) => forBot(botId).seedThread(botId, cached, cachedAt),
    loadOlderMessages: (botId) => forBot(botId).loadOlderMessages(botId),
    readMessages: (botId, place, limit) => forBot(botId).readMessages(botId, place, limit),
    viewBot: (botId, focused) => forBot(botId).viewBot(botId, focused),

    schedules: (botId) => {
      const existing = scheduleStores.get(botId);
      if (existing !== undefined) {
        return existing;
      }

      const known = current().botServer.get(botId);
      const key = known ?? primaryKey;
      const store = clientOf(key).schedules(botId);
      const tracked: Store<ReadonlyArray<Schedule> | null> = {
        get: () => {
          const list = store.get();
          for (const schedule of list ?? []) {
            scheduleServers.set(schedule.id, key);
          }

          return list;
        },
        subscribe: store.subscribe,
      };

      // A bot that no list holds yet can be on a server whose list has not come. The next call looks again.
      if (known !== undefined) {
        scheduleStores.set(botId, tracked);
      }

      return tracked;
    },

    skills: (botId) => forBot(botId).skills(botId),
    botSkills: (botId) => forBot(botId).botSkills(botId),
    saveBotSkill: (botId, skill, previousName) =>
      forBot(botId).saveBotSkill(botId, skill, previousName),
    deleteBotSkill: (botId, name) => forBot(botId).deleteBotSkill(botId, name),

    createBot: (bot, serverKey) => {
      const groupId = bot.projectId ?? null;
      const key = serverKey ?? groupById(groupId ?? "")?.members[0]?.server ?? primaryKey;

      return clientOf(key).createBot({ ...bot, projectId: projectOn(groupId, key) });
    },

    updateBot: (botId, changes) => forBot(botId).updateBot(botId, changes),
    setBotModel: (botId, model) => forBot(botId).setBotModel(botId, model),
    setBotUnread: (botId, unread) => forBot(botId).setBotUnread(botId, unread),
    readBot: (botId) =>
      forBot(botId)
        .setBotUnread(botId, false)
        .catch((error: unknown) => {
          // A call to a lost server fails with the reason of the lost connection, which is no error of the call.
          if (forBot(botId).connection.get() === "connected") {
            throw error;
          }
        }),
    setBotPinned: (botId, pinned) => forBot(botId).setBotPinned(botId, pinned),
    setBotMuted: (botId, muted) => forBot(botId).setBotMuted(botId, muted),

    reorderBots: async (botIds) => {
      // The order belongs to this device, so the bots of several servers can mix in a group. Other groups keep theirs.
      const shown = merged.bots.map((bot) => bot.id);
      const rest = shown.filter((botId) => !botIds.includes(botId));
      const first = shown.findIndex((botId) => botIds.includes(botId));
      const place =
        first === -1
          ? rest.length
          : shown.slice(0, first).filter((botId) => !botIds.includes(botId)).length;
      botOrder = [...rest.slice(0, place), ...botIds, ...rest.slice(place)];
      try {
        storage.setItem(BOT_ORDER_KEY, JSON.stringify(botOrder));
      } catch {
        // A full or blocked storage keeps the order until the app restarts.
      }

      inputs = [];
      refresh();
    },

    stopBrowser: (botId) => forBot(botId).stopBrowser(botId),
    navigateBrowser: (botId, action, target) =>
      forBot(botId).navigateBrowser(botId, action, target),
    duplicateBot: (botId) => forBot(botId).duplicateBot(botId),
    deleteBot: (botId) => forBot(botId).deleteBot(botId),

    createProject: (name, directory, serverKey) =>
      clientOf(serverKey ?? primaryKey).createProject(name, directory),

    setProjectDirectory: (projectId, directory, serverKey) =>
      clientOf(serverKey ?? primaryKey).setProjectDirectory(projectId, directory),

    createProjectOnServers: async (name, folders) => {
      const filled = [...folders].filter(([, folder]) => folder.trim() !== "");
      if (filled.length === 0) {
        await clientOf(primaryKey).createProject(name, null);

        return;
      }

      const results = await Promise.allSettled(
        filled.map(([key, folder]) => clientOf(key).createProject(name, folder.trim())),
      );

      if (results.every((result) => result.status === "fulfilled")) {
        return;
      }

      // Only the projects that this call made go, never one that existed before.
      await Promise.allSettled(
        results.map((result, index) =>
          result.status === "fulfilled"
            ? clientOf(filled[index]![0]).deleteProject(result.value.id)
            : undefined,
        ),
      );

      const failure: ProjectCreateFailure = {
        missingOn: filled.flatMap(([key], index) => {
          const result = results[index]!;

          return result.status === "rejected" &&
            hasErrorTag(result.reason, "ProjectDirectoryNotFound")
            ? [key]
            : [];
        }),
      };

      throw failure;
    },

    setProjectFolder: async (groupId, serverKey, folder) => {
      const group = groupById(groupId);
      const member = group?.members.find((each) => each.server === serverKey);
      const directory = folder.trim() === "" ? null : folder.trim();
      if (member !== undefined) {
        await clientOf(serverKey).setProjectDirectory(member.projectId, directory);

        return;
      }

      if (group === undefined || directory === null) {
        return;
      }

      await clientOf(serverKey).createProject(group.name, directory);
    },

    renameProject: async (groupId, name) => {
      const members = groupById(groupId)?.members ?? [{ server: primaryKey, projectId: groupId }];
      await Promise.all(
        members
          .filter((member) => stateOf(member.server) === "connected")
          .map((member) => clientOf(member.server).renameProject(member.projectId, name)),
      );
    },

    reorderProjects: async (groupIds, personalIndex) => {
      // The order of the groups belongs to this device, so another device keeps its own.
      projectOrder = { groups: groupIds, personalIndex };
      try {
        storage.setItem(PROJECT_ORDER_KEY, JSON.stringify(projectOrder));
      } catch {
        // A full or blocked storage keeps the order until the app restarts.
      }

      inputs = [];
      refresh();
    },

    deleteProject: async (groupId, serverKeys) => {
      const members = groupById(groupId)?.members ?? [{ server: primaryKey, projectId: groupId }];
      await Promise.all(
        members
          .filter((member) => serverKeys === undefined || serverKeys.includes(member.server))
          .map((member) => clientOf(member.server).deleteProject(member.projectId)),
      );
    },

    setBotProject: (botId, groupId) => {
      const key = keyOfBot(botId);

      return clientOf(key).setBotProject(botId, projectOn(groupId, key));
    },

    uploadAttachment: (botId, body, name, mediaType) =>
      forBot(botId).uploadAttachment(botId, body, name, mediaType),
    sendMessage: (botId, messageId, text, attachments, attachmentIds, replyToId) =>
      forBot(botId).sendMessage(botId, messageId, text, attachments, attachmentIds, replyToId),
    sendMessageWithFiles: (botId, messageId, text, files) =>
      forBot(botId).sendMessageWithFiles(botId, messageId, text, files),
    interruptBot: (botId) => forBot(botId).interruptBot(botId),
    forceStopBot: (botId) => forBot(botId).forceStopBot(botId),
    stopTask: (botId, taskId) => forBot(botId).stopTask(botId, taskId),
    resolveApproval: (botId, approvalId, decision) =>
      forBot(botId).resolveApproval(botId, approvalId, decision),
    resolveHandoff: (botId, handoffId) => forBot(botId).resolveHandoff(botId, handoffId),
    findLogins: (botId, url) => forBot(botId).findLogins(botId, url),
    copyLogin: (botId, fromBotId, url) => forBot(botId).copyLogin(botId, fromBotId, url),
    resolveLoginRequest: (botId, requestId, decision) =>
      forBot(botId).resolveLoginRequest(botId, requestId, decision),
    resolveCredentialRequest: (botId, requestId, values) =>
      forBot(botId).resolveCredentialRequest(botId, requestId, values),

    createSchedule: (botId, cron, prompt, place) =>
      forBot(botId).createSchedule(botId, cron, prompt, place),
    updateSchedule: (id, cron, prompt, place) =>
      clientOf(scheduleServers.get(id) ?? primaryKey).updateSchedule(id, cron, prompt, place),
    setSchedulePaused: (id, paused) =>
      clientOf(scheduleServers.get(id) ?? primaryKey).setSchedulePaused(id, paused),
    deleteSchedule: (id) => clientOf(scheduleServers.get(id) ?? primaryKey).deleteSchedule(id),

    getUpdateInfo: () => primary.getUpdateInfo(),
    getPullRequestSummary: (botId, ref) => forBot(botId).getPullRequestSummary(botId, ref),
    getPullRequest: (botId, ref) => forBot(botId).getPullRequest(botId, ref),
    replyToPullRequestThread: (botId, ref, threadId, body) =>
      forBot(botId).replyToPullRequestThread(botId, ref, threadId, body),
    resolvePullRequestThread: (botId, ref, threadId) =>
      forBot(botId).resolvePullRequestThread(botId, ref, threadId),
    commentOnPullRequest: (botId, ref, body) =>
      forBot(botId).commentOnPullRequest(botId, ref, body),
    reviewPullRequest: (botId, ref, event, body) =>
      forBot(botId).reviewPullRequest(botId, ref, event, body),
    submitPullRequestReview: (botId, ref, event, body, comments) =>
      forBot(botId).submitPullRequestReview(botId, ref, event, body, comments),
    listPullRequestReviewerCandidates: (botId, ref) =>
      forBot(botId).listPullRequestReviewerCandidates(botId, ref),
    requestPullRequestReviewer: (botId, ref, login) =>
      forBot(botId).requestPullRequestReviewer(botId, ref, login),
    setPullRequestFileViewed: (botId, ref, path, viewed) =>
      forBot(botId).setPullRequestFileViewed(botId, ref, path, viewed),
    markPullRequestFileViewed: (botId, ref, path, viewed) =>
      forBot(botId).markPullRequestFileViewed(botId, ref, path, viewed),
    getAccount: () => primary.getAccount(),
    setRemoteAccess: (enabled) => primary.setRemoteAccess(enabled),

    searchMessages: async (query, limit) => {
      // Each server finds its own hits. The newest hits of all servers come first.
      const found = await Promise.all(
        keys()
          .filter((key) => stateOf(key) === "connected")
          .map((key) =>
            clientOf(key)
              .searchMessages(query, limit)
              .catch(() => []),
          ),
      );

      return found.length === 1
        ? found[0]!
        : // Hermes in the mobile app has no `toSorted`, and `flat` already made a new array.
          found
            .flat()
            .sort((a, b) => b.createdAt - a.createdAt)
            .slice(0, limit);
    },

    readStreamCounts: () => primary.readStreamCounts(),
    reportDiagnostics: (report) => primary.reportDiagnostics(report),

    registerPushDevice: async (token) => {
      // The servers that are connected now get the token below, so the next look does not send it again.
      trackLost();
      pushToken = token;

      // A server that is offline now gets the token when it connects.
      await Promise.all(
        [...clients.values()].map((client) => client.registerPushDevice(token).catch(() => {})),
      );
    },
    unregisterPushDevice: async (token) => {
      pushToken = null;
      await Promise.all(
        [...clients.values()].map((client) => client.unregisterPushDevice(token).catch(() => {})),
      );
    },

    wake: () => {
      for (const [key, { backoff }] of backoffs) {
        if (clientOf(key).connection.get() !== "connected") {
          backoff.wake();
        }
      }
    },

    resubscribe: () => {
      for (const client of clients.values()) {
        client.resubscribe();
      }
    },

    ensureConnected: (hiddenMs = 0) => {
      let restarted = false;
      for (const client of clients.values()) {
        if (client.ensureConnected(hiddenMs)) {
          restarted = true;
        }
      }

      return restarted;
    },

    updateServer: () => primary.updateServer(),
    linkServer: (url, linkBack) => primary.linkServer(url, linkBack),
    unlinkServer: (url) => primary.unlinkServer(url),

    dispose: async () => {
      stopSources?.();
      await Promise.all([...clients.values()].map((client) => client.dispose()));
    },
  };
};
