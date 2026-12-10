import {
  isTestFile,
  languageOfPath,
  parsePatch,
  tokenizePatchRows,
  type PatchRow,
} from "@clots/client-runtime";
import type { PullRequest, PullRequestFile, PullRequestThread } from "@clots/contracts";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Check, ChevronLeft, ChevronRight } from "lucide-react-native";
import { useRef, useState, type ComponentRef } from "react";
import { Pressable, ScrollView, Text as ReactNativeText, useColorScheme, View } from "react-native";
import { KeyboardStickyView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Sheet, SheetControl, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Spinner } from "@/components/ui/spinner";
import { MONO_FAMILY, Text } from "@/components/ui/text";
import { useCssVariable } from "@/hooks/use-css-variable";
import { useTokenizer, type CodeLine } from "@/hooks/use-highlighted-code";
import { useStore } from "@/hooks/use-store";
import { changePullRequest, markPullRequestFileViewed, testsHidden } from "@/utils/pull-requests";

import { DiffStat } from "./parts";
import { ReplyBar } from "./reply-bar";
import { ThreadCard } from "./thread-card";
import { usePullRequest } from "./use-pull-request";

/** A row of the diff with the colored tokens of its code, or `null` while the language loads. */
type DiffRow = PatchRow & { readonly tokens: CodeLine | null };

/** A run of diff rows with no thread between them, or the thread that follows its line. */
type DiffPart =
  | { readonly kind: "rows"; readonly rows: ReadonlyArray<DiffRow> }
  | { readonly kind: "thread"; readonly thread: PullRequestThread };

/** Tells whether a thread belongs under a row: its line on its side of the diff. */
const isThreadRow = (thread: PullRequestThread, row: PatchRow) =>
  thread.line !== null && (thread.side === "LEFT" ? row.oldLine : row.newLine) === thread.line;

/**
 * Splits the diff of a file at its threads, so each thread shows under its line, and the code
 * between them scrolls sideways on its own. A thread whose line is not in the diff comes at the end.
 */
function splitAtThreads(rows: ReadonlyArray<DiffRow>, threads: ReadonlyArray<PullRequestThread>) {
  const parts: DiffPart[] = [];
  const placed = new Set<string>();
  let run: DiffRow[] = [];

  for (const row of rows) {
    run.push(row);
    const rowThreads = threads.filter((thread) => isThreadRow(thread, row));
    if (rowThreads.length === 0) {
      continue;
    }

    parts.push({ kind: "rows", rows: run });
    run = [];
    for (const thread of rowThreads) {
      parts.push({ kind: "thread", thread });
      placed.add(thread.id);
    }
  }

  if (run.length > 0) {
    parts.push({ kind: "rows", rows: run });
  }

  for (const thread of threads) {
    if (!placed.has(thread.id)) {
      parts.push({ kind: "thread", thread });
    }
  }

  return parts;
}

/**
 * The page of one file in the review sheet: its diff, with each thread under its line, and a pager
 * to the next and the previous file. A reply opens a bar on the keyboard.
 */
export function PullRequestFilePage() {
  const { client, botId, pullRequestRef, pullRequest, error } = usePullRequest();
  const { path } = useLocalSearchParams<{ path: string }>();
  const router = useRouter();
  const hideTests = useStore(testsHidden);
  const insets = useSafeAreaInsets();
  const [replyThreadId, setReplyThreadId] = useState<string | null>(null);
  const foreground = useCssVariable("--foreground");
  const file = pullRequest?.files.find((each) => each.path === path);
  const name = path.split("/").at(-1) ?? path;

  const reply = async (body: string) => {
    await changePullRequest(client, botId, pullRequestRef, () =>
      client.replyToPullRequestThread(botId, pullRequestRef, replyThreadId!, body),
    );
    setReplyThreadId(null);
  };

  return (
    <Sheet form>
      <SheetHeader
        left={
          <SheetControl
            accessibilityLabel="Files"
            onPress={() => router.back()}
            className="h-11 flex-row items-center gap-0.5 pr-3.5 pl-2"
          >
            <ChevronLeft size={22} color={foreground} />
            <Text className="text-[15px] text-foreground">Files</Text>
          </SheetControl>
        }
      >
        <SheetTitle>{name}</SheetTitle>
      </SheetHeader>
      {pullRequest === null ? (
        <View className="flex-1 items-center justify-center gap-2 px-8">
          {error === null ? (
            <Spinner size={18} />
          ) : (
            <Text selectable className="text-center text-sm text-muted-foreground">
              {error}
            </Text>
          )}
        </View>
      ) : (
        file !== undefined && (
          <>
            <FileDiff
              pullRequest={pullRequest}
              file={file}
              replyThreadId={replyThreadId}
              onReply={setReplyThreadId}
            />
            {replyThreadId === null ? (
              <Pager
                files={
                  hideTests
                    ? pullRequest.files.filter((each) => !isTestFile(each.path))
                    : pullRequest.files
                }
                path={path}
                onOpen={(next) => router.setParams({ path: next })}
              />
            ) : (
              <KeyboardStickyView offset={{ closed: 0, opened: insets.bottom }}>
                <ReplyBar onSend={reply} onCancel={() => setReplyThreadId(null)} />
              </KeyboardStickyView>
            )}
          </>
        )
      )}
    </Sheet>
  );
}

/** The file header and the diff, with the threads of the file under their lines. */
function FileDiff({
  pullRequest,
  file,
  replyThreadId,
  onReply,
}: {
  pullRequest: PullRequest;
  file: PullRequestFile;
  replyThreadId: string | null;
  onReply: (threadId: string) => void;
}) {
  const { thread: linkedThreadId } = useLocalSearchParams<{ thread?: string }>();
  const scrollView = useRef<ComponentRef<typeof ScrollView>>(null);
  const jumped = useRef(false);
  const threads = pullRequest.threads.filter((thread) => thread.path === file.path);
  const tokenizer = useTokenizer(languageOfPath(file.path));
  const rows = file.patch === null ? [] : parsePatch(file.patch);
  // Each side of the diff is one stream, so a comment or a string over several lines keeps its color.
  const tokens =
    tokenizer === null ? null : tokenizePatchRows(rows, (code) => tokenizer.tokenize(code).lines);
  const parts = splitAtThreads(
    rows.map((row, index) => ({ ...row, tokens: tokens?.[index] ?? null })),
    threads,
  );

  return (
    <ScrollView
      ref={scrollView}
      contentContainerClassName="gap-2.5 px-4 pt-2 pb-6"
      keyboardShouldPersistTaps="handled"
    >
      <FileHeader file={file} />
      {file.patch === null && (
        <Text className="py-4 text-center text-[13px] text-muted-foreground">
          GitHub shows no diff for this file.
        </Text>
      )}
      {parts.map((part, index) =>
        part.kind === "rows" ? (
          <DiffRows key={`rows-${index}`} rows={part.rows} />
        ) : (
          <View
            key={part.thread.id}
            // A link from the conversation opens the file at its thread, once.
            onLayout={(event) => {
              if (part.thread.id !== linkedThreadId || jumped.current) {
                return;
              }

              jumped.current = true;
              scrollView.current?.scrollTo({ y: event.nativeEvent.layout.y - 12 });
            }}
          >
            <ThreadCard
              thread={part.thread}
              replying={replyThreadId === part.thread.id}
              onReply={() => onReply(part.thread.id)}
            />
          </View>
        ),
      )}
    </ScrollView>
  );
}

/** The row over the diff: the path, the size of the change and the Viewed toggle of GitHub. */
function FileHeader({ file }: { file: PullRequestFile }) {
  const { client, botId, pullRequestRef } = usePullRequest();
  const [sending, setSending] = useState(false);
  const success = useCssVariable("--success");
  const mutedForeground = useCssVariable("--muted-foreground");

  const toggleViewed = async () => {
    setSending(true);
    await markPullRequestFileViewed(client, botId, pullRequestRef, file.path, !file.viewed).catch(
      () => {},
    );
    setSending(false);
  };

  return (
    <View className="h-10 flex-row items-center gap-2 rounded-xl bg-muted pr-1.5 pl-3">
      <Text numberOfLines={1} className="flex-1 text-[13px] font-medium text-foreground">
        {file.path}
      </Text>
      <DiffStat additions={file.additions} deletions={file.deletions} />
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ selected: file.viewed, disabled: sending }}
        disabled={sending}
        onPress={() => void toggleViewed()}
        hitSlop={6}
        className={`h-7 flex-row items-center gap-1 rounded-lg border border-border px-2 active:opacity-70 ${sending ? "opacity-50" : ""}`}
      >
        <Check size={12} color={file.viewed ? success : mutedForeground} />
        <Text className="text-xs text-muted-foreground">Viewed</Text>
      </Pressable>
    </View>
  );
}

/** The mark in front of the code of each kind of row. */
const ROW_MARKS = { add: "+", del: "−", context: " ", hunk: "" } as const;

/** The width of one digit of a line number in the code font at its size, in points. */
const DIGIT_WIDTH = 7;

/**
 * Draws rows of the diff in the code font, with the old and the new line number and the tint of an
 * added or a removed line. Long lines scroll sideways, so the code keeps its indent.
 */
function DiffRows({ rows }: { rows: ReadonlyArray<DiffRow> }) {
  const highest = Math.max(0, ...rows.map((row) => Math.max(row.oldLine ?? 0, row.newLine ?? 0)));
  // The columns fit the longest line number, so a number never wraps.
  const numberWidth = String(highest).length * DIGIT_WIDTH + 10;
  const foreground = useCssVariable("--foreground");
  const mutedForeground = useCssVariable("--muted-foreground");
  const tints = {
    add: useCssVariable("--diff-add"),
    del: useCssVariable("--diff-del"),
    context: "transparent",
    hunk: "transparent",
  };

  return (
    <View className="overflow-hidden rounded-xl border border-border">
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <View className="min-w-full py-1">
          {rows.map((row, index) => {
            return (
              <View
                key={index}
                className="flex-row pr-3"
                style={{ backgroundColor: tints[row.kind], minHeight: 20 }}
              >
                <LineNumber value={row.oldLine} width={numberWidth} color={mutedForeground} />
                <LineNumber value={row.newLine} width={numberWidth} color={mutedForeground} />
                <ReactNativeText
                  style={{
                    fontFamily: MONO_FAMILY,
                    fontSize: 12,
                    lineHeight: 20,
                    color: row.kind === "hunk" ? mutedForeground : foreground,
                  }}
                >
                  {row.kind === "hunk" ? (
                    row.text
                  ) : (
                    <RowCode row={row} mutedColor={mutedForeground} />
                  )}
                </ReactNativeText>
              </View>
            );
          })}
        </View>
      </ScrollView>
    </View>
  );
}

/** The sign and the code of a row that is not a hunk, in the colors of its tokens once they load. */
function RowCode({ row, mutedColor }: { row: DiffRow; mutedColor: string }) {
  const colorName = useColorScheme() === "dark" ? "--shiki-dark" : "--shiki-light";

  return (
    <>
      <ReactNativeText style={{ color: mutedColor }}>{`${ROW_MARKS[row.kind]} `}</ReactNativeText>
      {row.tokens === null
        ? row.text
        : row.tokens.map((token, index) => {
            const color = token.htmlStyle?.[colorName];

            return (
              <ReactNativeText key={index} style={color === undefined ? null : { color }}>
                {token.content}
              </ReactNativeText>
            );
          })}
    </>
  );
}

/** One line number of a diff row, or an empty column for a line that the side does not have. */
function LineNumber({
  value,
  width,
  color,
}: {
  value: number | null;
  width: number;
  color: string;
}) {
  return (
    <ReactNativeText
      numberOfLines={1}
      style={{
        width,
        paddingRight: 8,
        textAlign: "right",
        fontFamily: MONO_FAMILY,
        fontSize: 11,
        lineHeight: 20,
        color,
        opacity: 0.7,
      }}
    >
      {value ?? ""}
    </ReactNativeText>
  );
}

/** Goes to the previous and the next file, at the bottom of the file page. */
function Pager({
  files,
  path,
  onOpen,
}: {
  files: ReadonlyArray<PullRequestFile>;
  path: string;
  onOpen: (path: string) => void;
}) {
  const insets = useSafeAreaInsets();
  const foreground = useCssVariable("--foreground");
  const mutedForeground = useCssVariable("--muted-foreground");
  const index = files.findIndex((file) => file.path === path);
  const previous = files[index - 1];
  const next = files[index + 1];

  // A file that Hide tests left out has no place in the list.
  if (index === -1) {
    return null;
  }

  return (
    <View
      className="flex-row items-center border-t border-border px-2 pt-2"
      style={{ paddingBottom: Math.max(insets.bottom, 8) }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          previous === undefined ? "No previous file" : `Previous file, ${previous.path}`
        }
        disabled={previous === undefined}
        onPress={() => previous !== undefined && onOpen(previous.path)}
        className="h-10 flex-1 flex-row items-center gap-0.5 px-2 active:opacity-70"
      >
        <ChevronLeft size={16} color={previous === undefined ? mutedForeground : foreground} />
        <Text numberOfLines={1} className="shrink text-[13px] text-muted-foreground">
          {previous?.path.split("/").at(-1) ?? ""}
        </Text>
      </Pressable>
      <Text className="text-[13px] text-muted-foreground">
        {index + 1} of {files.length}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={next === undefined ? "No next file" : `Next file, ${next.path}`}
        disabled={next === undefined}
        onPress={() => next !== undefined && onOpen(next.path)}
        className="h-10 flex-1 flex-row items-center justify-end gap-0.5 px-2 active:opacity-70"
      >
        <Text numberOfLines={1} className="shrink text-[13px] text-foreground">
          {next?.path.split("/").at(-1) ?? ""}
        </Text>
        <ChevronRight size={16} color={next === undefined ? mutedForeground : foreground} />
      </Pressable>
    </View>
  );
}
