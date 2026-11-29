import type { BotSummary, MessageHit } from "@clots/contracts";
import { Stack, useNavigation, useRouter, type NativeStackNavigationProp } from "expo-router";
import { CircleX, X } from "lucide-react-native";
import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from "react";
import { Pressable, ScrollView, useWindowDimensions, View } from "react-native";

import { Character } from "@/components/character";
import { TopFade } from "@/components/ui/scroll-fade";
import { useCssVariable } from "@/hooks/use-css-variable";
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

/** The room that the close button and the edges of the header take from the search field on iOS. */
const TITLE_ROOM_IOS = 92;

/** Closes the search on Android. On iOS, the close button is a native bar item with the glass of the system. */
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
  const { width: windowWidth } = useWindowDimensions();
  const placeholder = useCssVariable("--muted-foreground");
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

  // The search waits for the typing to pause, and the answer to an older query does not arrive.
  useEffect(() => {
    if (!searchable) {
      return;
    }

    let current = true;
    const timer = setTimeout(
      () =>
        void client.searchMessages(needle, THREAD_HITS).then(
          (found) => current && setHits(found),
          () => undefined,
        ),
      THREAD_SEARCH_DELAY_MS,
    );

    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [client, needle, searchable]);

  // On Android, a field in the header does not take the focus by itself.
  useEffect(
    () => navigation.addListener("transitionEnd", () => field.current?.focus()),
    [navigation],
  );

  return (
    <>
      <Stack.Screen
        options={{
          title: "Search",
          // The screen has a close button, so it shows no way back.
          headerBackVisible: false,
          ...(IOS ? {} : { headerRight: () => <CloseButton onPress={() => router.back()} /> }),
          headerTitle: () => (
            <View
              className="flex-row items-center"
              // A title on iOS is as wide as its content, so the field states the room next to the close button.
              style={IOS ? { width: windowWidth - TITLE_ROOM_IOS } : { flex: 1 }}
            >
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
              {/* iOS clears the field with its own button in the field. */}
              {!IOS && query !== "" && (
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
      {IOS && (
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Button
            icon="xmark"
            accessibilityLabel="Close"
            onPress={() => router.back()}
          />
        </Stack.Toolbar>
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
      <TopFade />
    </>
  );
}
