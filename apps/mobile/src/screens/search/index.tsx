import type { BotSummary, MessageHit } from "@clots/contracts";
import { Stack, useNavigation, useRouter, type NativeStackNavigationProp } from "expo-router";
import { CircleX, Search as SearchIcon, X } from "lucide-react-native";
import { useRef, useState, type ComponentRef, type ReactNode } from "react";
import { Pressable, ScrollView, View } from "react-native";

import { Character } from "@/components/character";
import { GlassSurface } from "@/components/ui/glass-surface";
import { TopFade } from "@/components/ui/scroll-fade";
import { SheetControl } from "@/components/ui/sheet";
import { useCssVariable } from "@/hooks/use-css-variable";
import { useMountEffect } from "@/hooks/use-mount-effect";
import { useStore } from "@/hooks/use-store";
import type { Server } from "@/utils/server";

import { BotResult, MessageResult } from "./results";
import { Text, TextInput } from "@/components/ui/text";

/** The thread search starts from this many characters, and shows at most this many lines. */
const THREAD_QUERY_MIN = 2;

const THREAD_HITS = 4;

/** How long the thread search waits for the typing to pause. */
const THREAD_SEARCH_DELAY_MS = 150;

/** Puts the bots in the order of their last message. */
const byRecent = (bots: ReadonlyArray<BotSummary>) =>
  // Hermes has no `toSorted`.
  [...bots].sort((a, b) => (b.lastMessageAt ?? 0) - (a.lastMessageAt ?? 0));

const IOS = process.env.EXPO_OS === "ios";

/**
 * Asks the server for thread messages that match the query once the typing pauses. Each query
 * mounts it again, so the answer to an older query does not arrive.
 */
function MessageSearch({
  client,
  query,
  onFound,
}: {
  client: Server["client"];
  query: string;
  onFound: (hits: ReadonlyArray<MessageHit>) => void;
}) {
  useMountEffect(() => {
    let current = true;
    const timer = setTimeout(
      () =>
        void client.searchMessages(query, THREAD_HITS).then(
          (found) => current && onFound(found),
          () => undefined,
        ),
      THREAD_SEARCH_DELAY_MS,
    );

    return () => {
      current = false;
      clearTimeout(timer);
    };
  });

  return null;
}

/** Closes the search on Android. On iOS, the close button is a glass control next to the field. */
function CloseButton({ onPress }: { onPress: () => void }) {
  const foreground = useCssVariable("--foreground");

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Close"
      hitSlop={13}
      onPress={onPress}
      className="ml-3"
    >
      <X size={18} color={foreground} />
    </Pressable>
  );
}

/** Shows the results of one kind under their label. */
function ResultGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View>
      <Text className="px-2.5 pt-1.5 pb-1 text-sm text-muted-foreground">{label}</Text>
      {children}
    </View>
  );
}

/** Searches the bots by name and project, and the threads by the text of their messages. */
export function Search({ server: { client } }: { server: Server }) {
  const bots = useStore(client.bots);
  const projects = useStore(client.projects);
  const [query, setQuery] = useState("");
  // The last results stay until the new ones arrive, so the list does not flicker.
  const [hits, setHits] = useState<ReadonlyArray<MessageHit>>([]);
  const field = useRef<ComponentRef<typeof TextInput>>(null);
  const navigation = useNavigation<NativeStackNavigationProp<Record<string, undefined>>>();
  const router = useRouter();
  const placeholder = useCssVariable("--muted-foreground");
  const foreground = useCssVariable("--foreground");
  const needle = query.trim().toLowerCase();
  const searchable = needle.length >= THREAD_QUERY_MIN;
  const projectNames = new Map(projects.map((project) => [project.id, project.name]));
  const projectOf = (bot: BotSummary) =>
    bot.projectId === null ? undefined : projectNames.get(bot.projectId);
  const matches = (text: string | undefined) =>
    text !== undefined && text.toLowerCase().includes(needle);
  const botsById = new Map(bots.map((bot) => [bot.id, bot]));

  const foundBots = byRecent(bots).filter(
    (bot) => needle === "" || matches(bot.name) || matches(projectOf(bot)),
  );

  const foundMessages = (searchable ? hits : []).flatMap((hit) => {
    const bot = botsById.get(hit.botId);

    return bot === undefined ? [] : [{ hit, bot }];
  });
  const empty = foundBots.length === 0 && foundMessages.length === 0;

  // On Android, a field in the header does not take the focus by itself.
  useMountEffect(() => navigation.addListener("transitionEnd", () => field.current?.focus()));

  const searchField = (
    <TextInput
      ref={field}
      value={query}
      onChangeText={setQuery}
      accessibilityLabel="Search"
      placeholder="Search bots and threads"
      placeholderTextColor={placeholder}
      autoFocus
      autoCapitalize="none"
      autoCorrect={false}
      returnKeyType="search"
      clearButtonMode="while-editing"
      className="flex-1 text-base text-foreground"
      // Android ignores the padding classes on a text field, so the padding is a style.
      style={{ paddingHorizontal: 0, paddingVertical: 8 }}
    />
  );

  return (
    <>
      {searchable && (
        <MessageSearch key={needle} client={client} query={needle} onFound={setHits} />
      )}
      {IOS ? (
        // A field in the native header can stay away on iOS, so the screen draws its own header there.
        <View className="flex-row items-center gap-2 bg-background px-4 pt-4 pb-2">
          <View className="flex-1">
            <GlassSurface className="h-11 flex-row items-center gap-2 px-3.5">
              <SearchIcon size={18} color={placeholder} />
              {searchField}
            </GlassSurface>
          </View>
          <SheetControl
            accessibilityLabel="Close"
            onPress={() => router.back()}
            className="size-11 items-center justify-center"
          >
            <X size={20} color={foreground} />
          </SheetControl>
        </View>
      ) : (
        <Stack.Screen
          options={{
            title: "Search",
            // The screen has a close button, so it shows no way back.
            headerBackVisible: false,
            headerRight: () => <CloseButton onPress={() => router.back()} />,
            headerTitle: () => (
              <View className="flex-1 flex-row items-center">
                {searchField}
                {query !== "" && (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Clear the search"
                    hitSlop={11}
                    onPress={() => {
                      setQuery("");
                      field.current?.focus();
                    }}
                  >
                    <CircleX size={18} color={placeholder} />
                  </Pressable>
                )}
              </View>
            ),
          }}
        />
      )}
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        className="bg-background"
        contentContainerClassName="gap-3 px-1.5 py-3"
      >
        {empty && (
          <View className="items-center gap-3 py-4">
            <Character shape="puddle" color="gray" size={64} />
            <Text className="text-sm text-muted-foreground">No results for “{query.trim()}”</Text>
          </View>
        )}
        {foundBots.length > 0 && (
          <ResultGroup label="Bots">
            {foundBots.map((bot) => (
              <BotResult key={bot.id} bot={bot} query={needle} projectName={projectOf(bot)} />
            ))}
          </ResultGroup>
        )}
        {foundMessages.length > 0 && (
          <ResultGroup label="In threads">
            {foundMessages.map(({ hit, bot }) => (
              <MessageResult key={hit.messageId} hit={hit} bot={bot} query={needle} />
            ))}
          </ResultGroup>
        )}
      </ScrollView>
      {/* The header of iOS is a part of the screen, so no content scrolls under it. */}
      {!IOS && <TopFade />}
    </>
  );
}
