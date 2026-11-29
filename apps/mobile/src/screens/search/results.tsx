import { formatRecent, moodOf } from "@clots/client-runtime";
import type { BotSummary, MessageHit } from "@clots/contracts";
import { Link } from "expo-router";
import { Pressable, View } from "react-native";

import { Character } from "@/components/character";
import { Text } from "@/components/ui/text";

/** How far into a line a match may start before the line loses its beginning. */
const LINE_LEAD = 36;

/** How many characters before the match a cut line keeps. */
const LINE_CONTEXT = 24;

/** The color of a status line that waits for the operator: the warn color of a usage limit near its end. */
const WAITING_TEXT = "text-[#b07610] dark:text-[#f5a524]";

/** One row of the result list. */
const ROW = "min-h-11 flex-row items-center gap-3 rounded-[14px] px-2.5 py-2 active:bg-accent";

/** Picks the line of a message that holds the match, as plain text, and cuts its start so the match stays in view. */
const matchLine = (text: string, term: string) => {
  const lines = text.split("\n");
  const line = (lines.find((candidate) => candidate.toLowerCase().includes(term)) ?? lines[0] ?? "")
    .replaceAll(/[#*_`>]+/g, "")
    .replaceAll(/\s+/g, " ")
    .trim();
  const start = line.toLowerCase().indexOf(term);
  if (start <= LINE_LEAD) {
    return line;
  }

  return `…${line.slice(start - LINE_CONTEXT)}`;
};

/** Shows the part of a text that matches the query in a stronger weight. */
function Highlight({ text, query }: { text: string; query: string }) {
  const start = query === "" ? -1 : text.toLowerCase().indexOf(query);
  if (start < 0) {
    return text;
  }

  return (
    <>
      {text.slice(0, start)}
      <Text className="font-semibold text-foreground">
        {text.slice(start, start + query.length)}
      </Text>
      {text.slice(start + query.length)}
    </>
  );
}

/** Shows one bot: its clot, its name and project, and its status line. It opens the thread of the bot. */
export function BotResult({
  bot,
  query,
  projectName,
}: {
  bot: BotSummary;
  query: string;
  projectName: string | undefined;
}) {
  return (
    <Link href={{ pathname: "/bots/[botId]", params: { botId: bot.id } }} asChild>
      <Pressable className={ROW}>
        <Character shape={bot.shape} color={bot.color} mood={moodOf(bot)} size={34} />
        <View className="min-w-0 flex-1">
          <View className="flex-row items-baseline gap-2">
            <Text numberOfLines={1} className="shrink text-base font-medium text-foreground">
              <Highlight text={bot.name} query={query} />
            </Text>
            {projectName !== undefined && (
              <Text className="text-xs text-muted-foreground">
                <Highlight text={projectName} query={query} />
              </Text>
            )}
          </View>
          <Text
            numberOfLines={1}
            className={`text-sm ${bot.status === "waiting" ? WAITING_TEXT : "text-muted-foreground"}`}
          >
            {bot.statusLine}
          </Text>
        </View>
      </Pressable>
    </Link>
  );
}

/** Shows one thread message: the small clot and the name of its bot, the line with the match, and when it was sent. */
export function MessageResult({
  hit,
  bot,
  query,
}: {
  hit: MessageHit;
  bot: BotSummary;
  query: string;
}) {
  // The server matches each word as a word start, so a query of several words may not be in the text as a whole.
  const term = hit.text.toLowerCase().includes(query) ? query : (query.split(" ")[0] ?? query);

  return (
    <Link
      href={{
        pathname: "/bots/[botId]",
        // The thread does not open at a message yet. It will read these two to do so.
        params: { botId: bot.id, jumpTo: hit.messageId, jumpSequence: hit.sequence },
      }}
      asChild
    >
      <Pressable className={ROW}>
        <View className="size-[34px] items-center justify-center">
          <Character shape={bot.shape} color={bot.color} mood={moodOf(bot)} size={26} />
        </View>
        <View className="min-w-0 flex-1">
          <Text numberOfLines={1} className="text-base font-medium text-foreground">
            {bot.name}
          </Text>
          <Text numberOfLines={1} className="text-sm text-muted-foreground">
            <Highlight text={matchLine(hit.text, term)} query={term} />
          </Text>
        </View>
        <Text className="text-xs text-muted-foreground">{formatRecent(hit.createdAt)}</Text>
      </Pressable>
    </Link>
  );
}
