import {
  botRows,
  groupBots,
  INBOX_SECTION_NAMES,
  inboxSections,
  needsOperator,
  PINNED,
  type Servers,
} from "@clots/client-runtime";
import type { BotSummary } from "@clots/contracts";

import { useStore } from "@/hooks/use-store";
import { server } from "@/utils/server";

import { BotGroup } from "./groups";

/** The list of an app that has no server yet. */
const NO_LIST = { get: () => [], subscribe: () => () => {} };

/**
 * Checks whether a bot in the project view needs the operator, for the dot on the Inbox button. An
 * offline bot does not count, as its row shows no dot.
 */
export function useInboxDot() {
  const client = useStore(server)?.client;
  const bots = useStore(client?.bots ?? NO_LIST) as ReadonlyArray<BotSummary>;
  const list = useStore(client?.list ?? NO_LIST);
  const liveKeys = new Set(list.filter((each) => each.live).map((each) => each.key));

  return bots.some((bot) => {
    const key = client?.serverOfBot(bot.id)?.key;

    return needsOperator(bot) && (key === undefined || liveKeys.has(key));
  });
}

/**
 * Lists the bots that are not pinned by what they need from the operator: Needs you, New, Working
 * and Done, as the inbox view of the web client does. A section without bots stays away.
 */
export function InboxSections({ client }: { client: Servers }) {
  const bots = useStore(client.bots);
  const projects = useStore(client.projects);
  const groups = groupBots(bots, projects);
  const rows = Object.entries(groups)
    .filter(([group]) => group !== PINNED)
    .flatMap(([, botIds]) => botRows(bots, botIds));
  const projectNames = new Map(projects.map((project) => [project.id, project.name]));

  return inboxSections(rows).map((section) => (
    <BotGroup
      key={section.id}
      client={client}
      group={`inbox:${section.id}`}
      // Done starts closed: those bots wait for nothing.
      closedByDefault={section.id === "done"}
      project={undefined}
      name={INBOX_SECTION_NAMES[section.id]}
      botCount={section.rows.length}
      rows={section.rows}
      empty={null}
      projectOf={(bot) => projectNames.get(bot.projectId ?? "") ?? "Personal"}
    />
  ));
}
