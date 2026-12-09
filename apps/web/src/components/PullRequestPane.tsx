import {
  formatAge,
  languageOfPath,
  parsePatch,
  tokenizePatchRows,
  type PatchRow,
} from "@clots/client-runtime";
import type {
  BotId,
  PullRequest,
  PullRequestFile,
  PullRequestSummary,
  PullRequestThread,
} from "@clots/contracts";
import {
  CheckIcon,
  ChevronDownIcon,
  ExternalLinkIcon,
  FlaskConicalIcon,
  FlaskConicalOffIcon,
  GitPullRequestIcon,
  LoaderCircleIcon,
  MessageCircleIcon,
  XIcon,
} from "lucide-react";
import { useRef, useState, type MouseEvent, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useHighlighter } from "@/hooks/use-highlighted-code";
import { useMountEffect } from "@/hooks/use-mount-effect";

import { client } from "../client.ts";
import {
  loadPullRequest,
  markPullRequestFileViewed,
  usePendingComments,
  usePullRequest,
  usePullRequestSummary,
  writePullRequest,
  type OpenPullRequest,
} from "../pull-requests.ts";
import { Markdown } from "./Markdown.tsx";
import {
  ChecksIcon,
  DiffStat,
  HANGING_LISTS,
  NO_REFERENCES,
  canReview,
  ReviewButtons,
  shownFiles,
  useHideTests,
} from "./PullRequestParts.tsx";
import { CommentBox, PendingCard } from "./PullRequestLineComments.tsx";
import { Reviewers } from "./PullRequestReviewers.tsx";
import { Avatar, CommentHead, ThreadCard } from "./PullRequestThread.tsx";

/** The tabs of the pane. */
type Tab = "description" | "conversation" | "files";

/** A small count, such as the open threads of a file. */
function CountPill({ count }: { count: number }) {
  return (
    <span className="flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-secondary px-1 text-[11px] text-muted-foreground tabular-nums">
      {count}
    </span>
  );
}

/** Says how long ago the pull request opened, in the short form of the comment times. */
const openedAgo = (createdAt: number) => {
  const age = formatAge(createdAt);

  return age === "now" ? "now" : `${age} ago`;
};

/** Shows the pull request's own number, which opens it on GitHub. */
function GitHubLink({ pull }: { pull: PullRequestSummary }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <a
            href={pull.url}
            target="_blank"
            rel="noreferrer"
            className="group flex shrink-0 items-center gap-1 text-muted-foreground transition-colors duration-150 hover:text-foreground hover:underline hover:underline-offset-3"
          />
        }
      >
        #{pull.ref.number}
        <ExternalLinkIcon className="size-3 opacity-0 transition-opacity duration-150 group-hover:opacity-100" />
      </TooltipTrigger>
      <TooltipContent>Open on GitHub</TooltipContent>
    </Tooltip>
  );
}

/** Finds where each thread shows in a diff: after the row of its line, on its side. */
const threadsAt = (
  threads: ReadonlyArray<PullRequestThread>,
  line: number | null,
  side: "LEFT" | "RIGHT",
) =>
  line === null ? [] : threads.filter((thread) => thread.line === line && thread.side === side);

/** The rows that the operator selected by their line numbers, from `anchor` to `end` in either order. */
interface LineSelection {
  readonly anchor: number;
  readonly end: number;
}

/**
 * Shows one file: its header with the Viewed toggle, then its unified diff with the threads under
 * their lines. A click on a line number selects the line, and a drag or a shift-click selects a range
 * within one hunk. The comment box then opens under the last selected line.
 */
function FileDiff({
  botId,
  pull,
  file,
}: {
  botId: BotId;
  pull: PullRequest;
  file: PullRequestFile;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [selection, setSelection] = useState<LineSelection | null>(null);
  const [writing, setWriting] = useState(false);
  const dragging = useRef(false);
  const pending = usePendingComments(pull.ref).filter((comment) => comment.path === file.path);
  const threads = pull.threads.filter((thread) => thread.path === file.path);
  // A thread whose code moved away has no line in this diff, so it shows after the diff.
  const unplaced = threads.filter((thread) => thread.line === null);
  const rows = file.patch === null ? [] : parsePatch(file.patch);
  const highlighter = useHighlighter(languageOfPath(file.path));
  const code =
    highlighter === null
      ? null
      : tokenizePatchRows(rows, (side) => highlighter.highlight(side).lines);
  // Each thread's key holds its resolved state, so a thread folds into its row once it is resolved, as on GitHub.

  const first = selection === null ? -1 : Math.min(selection.anchor, selection.end);
  const last = selection === null ? -1 : Math.max(selection.anchor, selection.end);

  /** Tells whether a range from the anchor to `index` stays within one hunk, as GitHub needs. */
  const inAnchorHunk = (anchor: number, index: number) =>
    !rows
      .slice(Math.min(anchor, index), Math.max(anchor, index) + 1)
      .some((row) => row.kind === "hunk");

  const startSelection = (index: number, extend: boolean) => {
    // A new selection waits until the open box closes, as in t3code.
    if (writing) {
      return;
    }

    if (extend && selection !== null && inAnchorHunk(selection.anchor, index)) {
      setSelection({ anchor: selection.anchor, end: index });
    } else {
      setSelection({ anchor: index, end: index });
    }

    dragging.current = true;
    // The button can come up outside the diff, so the window hears it.
    window.addEventListener(
      "mouseup",
      () => {
        dragging.current = false;
        setWriting(true);
      },
      { once: true },
    );
  };

  const extendSelection = (index: number) => {
    if (dragging.current && selection !== null && inAnchorHunk(selection.anchor, index)) {
      setSelection({ anchor: selection.anchor, end: index });
    }
  };

  const closeBox = () => {
    setWriting(false);
    setSelection(null);
  };

  /** Finds the pending comments that end on a row, on its side. */
  const pendingAt = (row: PatchRow) =>
    pending.filter(
      (comment) =>
        (comment.side === "RIGHT" && comment.line === row.newLine && row.kind !== "del") ||
        (comment.side === "LEFT" && comment.line === row.oldLine && row.kind === "del"),
    );

  const toggleViewed = () =>
    void markPullRequestFileViewed(botId, pull.ref, file.path, !file.viewed).catch(() => undefined);

  return (
    <div id={`file-${file.path}`} className="overflow-hidden rounded-xl border">
      <div className="flex h-11 items-center gap-2 bg-muted/40 pr-2 pl-1">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={collapsed ? "Show the diff" : "Hide the diff"}
          onClick={() => setCollapsed(!collapsed)}
        >
          <ChevronDownIcon
            className={`transition-transform duration-200 ease-out ${collapsed ? "-rotate-90" : ""}`}
          />
        </Button>
        <span className="min-w-0 flex-1 truncate text-[0.8125rem]">{file.path}</span>
        <span className="text-[0.8125rem]">
          <DiffStat additions={file.additions} deletions={file.deletions} />
        </span>
        <Button
          variant="outline"
          size="sm"
          aria-pressed={file.viewed}
          className="h-7 gap-1 rounded-full px-2.5 text-[0.8125rem] font-normal text-muted-foreground aria-pressed:text-foreground"
          onClick={toggleViewed}
        >
          <CheckIcon className={file.viewed ? "text-success" : ""} />
          Viewed
        </Button>
      </div>

      {!collapsed && (
        <div className="overflow-x-auto font-mono text-[0.78rem] leading-[1.6]">
          {file.patch === null && (
            <p className="px-4 py-3 font-sans text-muted-foreground">
              GitHub shows no diff for this file.
            </p>
          )}
          {rows.map((row, index) => (
            <div key={index}>
              <DiffRow
                row={row}
                code={code?.[index] ?? row.text}
                selected={index >= first && index <= last}
                onNumberDown={(extend) => startSelection(index, extend)}
                onNumberEnter={() => extendSelection(index)}
              />
              {row.kind !== "hunk" &&
                [
                  ...threadsAt(threads, row.newLine, "RIGHT"),
                  ...threadsAt(threads, row.oldLine, "LEFT"),
                ].map((thread) => (
                  <div key={`${thread.id}:${thread.resolved}`} className="py-2">
                    <ThreadCard botId={botId} pull={pull} thread={thread} />
                  </div>
                ))}
              {row.kind !== "hunk" &&
                pendingAt(row).map((comment) => (
                  <PendingCard key={comment.id} botId={botId} pull={pull} comment={comment} />
                ))}
              {writing && index === last && (
                <CommentBox
                  botId={botId}
                  pull={pull}
                  path={file.path}
                  selected={rows.slice(first, last + 1)}
                  onDone={closeBox}
                />
              )}
            </div>
          ))}
          {unplaced.map((thread) => (
            <div key={`${thread.id}:${thread.resolved}`} className="py-2">
              <ThreadCard botId={botId} pull={pull} thread={thread} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const ROW_TINTS = {
  hunk: "bg-muted/40 text-muted-foreground",
  add: "bg-diff-add",
  del: "bg-diff-del",
  context: "",
} as const;

const ROW_MARKS = { hunk: "", add: "+", del: "-", context: "" } as const;

/**
 * Shows one diff row: the old and new line numbers, the mark and the code. The two number columns and
 * the mark take 82 px, the left margin of a thread card, so a card lines up with the code.
 */
function DiffRow({
  row,
  code,
  selected,
  onNumberDown,
  onNumberEnter,
}: {
  row: PatchRow;
  code: ReactNode;
  selected: boolean;
  onNumberDown: (extend: boolean) => void;
  onNumberEnter: () => void;
}) {
  const selectable = row.kind !== "hunk";
  const number = `w-8 shrink-0 pr-1.5 text-right select-none ${selected ? "text-attention" : "text-muted-foreground"} ${selectable ? "cursor-pointer" : ""}`;
  const numberEvents = selectable
    ? {
        onMouseDown: (event: MouseEvent) => {
          event.preventDefault();
          onNumberDown(event.shiftKey);
        },
        onMouseEnter: onNumberEnter,
      }
    : {};

  return (
    <div
      className={`flex min-w-max whitespace-pre ${ROW_TINTS[row.kind]} ${selected ? "relative after:pointer-events-none after:absolute after:inset-0 after:bg-attention/12" : ""}`}
    >
      <span className={number} {...numberEvents}>
        {row.oldLine ?? ""}
      </span>
      <span className={number} {...numberEvents}>
        {row.newLine ?? ""}
      </span>
      <span className="w-[18px] shrink-0 text-center text-muted-foreground select-none">
        {ROW_MARKS[row.kind]}
      </span>
      <span className="pr-4">{code}</span>
    </div>
  );
}

const REVIEW_LABELS = {
  approved: "approved",
  changes_requested: "requested changes",
  commented: "reviewed",
} as const;

/** Shows the comments and review bodies, oldest first, and a box that comments on the pull request. */
function Conversation({
  botId,
  pull,
  onJump,
}: {
  botId: BotId;
  pull: PullRequest;
  onJump: (path: string, threadId: string) => void;
}) {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const comment = () => {
    setSending(true);
    setError(null);
    writePullRequest(pull.ref, client.commentOnPullRequest(botId, pull.ref, text.trim())).then(
      () => {
        setSending(false);
        setText("");
      },
      (failure: Error) => {
        setSending(false);
        setError(failure.message);
      },
    );
  };

  return (
    <div className="flex flex-col gap-2.5">
      {pull.conversation.map((item) => (
        <div key={item.id} className="rounded-xl bg-muted px-3 py-2.5 text-sm leading-normal">
          <CommentHead author={item.author} createdAt={item.createdAt}>
            {item.reviewState !== undefined && (
              <span className="text-muted-foreground">{REVIEW_LABELS[item.reviewState]}</span>
            )}
          </CommentHead>
          {item.body.trim() !== "" && (
            <div className="mt-0.5 break-words">
              <Markdown botId={botId} references={NO_REFERENCES} fromGitHub>
                {item.body}
              </Markdown>
            </div>
          )}
          {item.lineComments?.map((line) => (
            <Button
              key={line.threadId}
              variant="link"
              className="mt-1 flex h-auto gap-1 p-0 text-xs font-normal text-muted-foreground"
              onClick={() => onJump(line.path, line.threadId)}
            >
              <MessageCircleIcon className="size-3" />
              Commented on <u>{line.path.split("/").pop()}</u>
              {line.line === null ? "" : ` line ${line.line}`}
            </Button>
          ))}
        </div>
      ))}
      <div className="mt-2 flex flex-col gap-2">
        <Textarea
          className="resize-none"
          value={text}
          placeholder="Comment on this pull request"
          aria-label="Comment on this pull request"
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && text.trim() !== "") {
              comment();
            }
          }}
        />
        {error !== null && <p className="text-xs text-destructive">{error}</p>}
        <div className="flex justify-end">
          <Button size="sm" disabled={text.trim() === "" || sending} onClick={comment}>
            Comment
          </Button>
        </div>
      </div>
    </div>
  );
}

/** Asks GitHub for the pull request again each time the pane opens it, so it shows new comments. */
function RefreshOnOpen({ botId, pull }: { botId: BotId; pull: OpenPullRequest["ref"] }) {
  useMountEffect(() => {
    void loadPullRequest(botId, pull, { force: true });
  });

  return null;
}

/** Scrolls an element into view once it shows, such as the file that the pane opened at. */
function ScrollTo({
  elementId,
  block,
  onDone,
}: {
  elementId: string;
  block: ScrollLogicalPosition;
  onDone: () => void;
}) {
  useMountEffect(() => {
    const frame = requestAnimationFrame(() => {
      document.getElementById(elementId)?.scrollIntoView({ block });
      onDone();
    });

    return () => cancelAnimationFrame(frame);
  });

  return null;
}

/** The class of a tab. The open one gets the secondary fill. */
const tabClass = (open: boolean) =>
  `h-7 gap-1.5 rounded-full px-2.5 text-[0.8125rem] font-medium ${open ? "bg-secondary text-foreground hover:bg-secondary" : "text-muted-foreground"}`;

/**
 * Shows a pull request in the right pane of the bot page: the description, the conversation and the
 * diff of every file with its threads. The footer approves or requests changes. Each open starts on
 * the description, or on the files at the file that opened it.
 */
export function PullRequestPane({ open, onClose }: { open: OpenPullRequest; onClose: () => void }) {
  const state = usePullRequest(open.botId, open.ref);
  const summaryState = usePullRequestSummary(open.botId, open.ref);
  const summary = summaryState.status === "loaded" ? summaryState.summary : null;

  return (
    <>
      <RefreshOnOpen key={open.id} botId={open.botId} pull={open.ref} />
      {state.status === "loaded" ? (
        <PaneBody key={open.id} open={open} pull={state.pull} onClose={onClose} />
      ) : (
        <PaneLoading
          open={open}
          summary={summary}
          error={state.status === "failed" ? state.message : null}
          onClose={onClose}
        />
      )}
    </>
  );
}

/** Shows the pane header immediately from the summary while the full diff and threads load. */
function PaneLoading({
  open,
  summary,
  error,
  onClose,
}: {
  open: OpenPullRequest;
  summary: PullRequestSummary | null;
  error: string | null;
  onClose: () => void;
}) {
  return (
    <>
      <header className="window-drag flex h-13 shrink-0 items-center gap-2.5 px-3">
        <GitPullRequestIcon className="size-4 shrink-0 text-muted-foreground" />
        <h2 className="min-w-0 truncate text-sm font-medium">
          {summary?.title ?? `${open.ref.repo} #${open.ref.number}`}
        </h2>
        {summary !== null && (
          <>
            <GitHubLink pull={summary} />
            <ChecksIcon pull={summary} />
          </>
        )}
        <Button
          variant="secondary"
          size="icon"
          aria-label="Close pull request"
          className="ml-auto shrink-0 rounded-full"
          onClick={onClose}
        >
          <XIcon />
        </Button>
      </header>
      <div className="flex min-h-0 flex-1 items-center justify-center px-6">
        {error === null ? (
          <LoaderCircleIcon
            aria-label="Loading pull request"
            className="size-4 text-muted-foreground motion-safe:animate-spin"
          />
        ) : (
          <p className="text-center text-sm text-muted-foreground">{error}</p>
        )}
      </div>
    </>
  );
}

function PaneBody({
  open,
  pull,
  onClose,
}: {
  open: OpenPullRequest;
  pull: PullRequest;
  onClose: () => void;
}) {
  const { botId } = open;
  const [hideTests, toggleHideTests] = useHideTests();
  const { files } = shownFiles(pull, hideTests);
  const [tab, setTab] = useState<Tab>(open.file === null ? "description" : "files");
  // The place that the Files tab scrolls to once, when it shows next. Each one gets a new key.
  const [scrollTarget, setScrollTarget] = useState<{
    key: number;
    elementId: string;
    block: ScrollLogicalPosition;
  } | null>(() =>
    open.file === null ? null : { key: 0, elementId: `file-${open.file}`, block: "start" },
  );

  const jump = (path: string, threadId: string) => {
    // A hidden test file shows again, so the thread has a place to scroll to.
    if (hideTests && !files.some((file) => file.path === path)) {
      toggleHideTests();
    }

    setTab("files");
    setScrollTarget({
      key: Date.now(),
      elementId: `thread-${threadId}`,
      block: "center",
    });
  };

  const testToggleLabel = hideTests ? "Show test files" : "Hide test files";

  return (
    <>
      <header className="window-drag flex h-13 shrink-0 items-center gap-2.5 px-3">
        <GitPullRequestIcon className="size-4 shrink-0 text-muted-foreground" />
        <h2 className="min-w-0 truncate text-sm font-medium">{pull.title}</h2>
        <GitHubLink pull={pull} />
        <ChecksIcon pull={pull} />
        <Button
          variant="secondary"
          size="icon"
          aria-label="Close pull request"
          className="ml-auto shrink-0 rounded-full"
          onClick={onClose}
        >
          <XIcon />
        </Button>
      </header>

      <div className="flex shrink-0 items-center gap-1 px-3 pb-2">
        <Button
          variant="ghost"
          aria-pressed={tab === "description"}
          className={tabClass(tab === "description")}
          onClick={() => setTab("description")}
        >
          Description
        </Button>
        <Button
          variant="ghost"
          aria-pressed={tab === "conversation"}
          className={tabClass(tab === "conversation")}
          onClick={() => setTab("conversation")}
        >
          Conversation
          <CountPill count={pull.conversation.length} />
        </Button>
        <Button
          variant="ghost"
          aria-pressed={tab === "files"}
          className={tabClass(tab === "files")}
          onClick={() => setTab("files")}
        >
          Files
          <CountPill count={files.length} />
        </Button>
        {tab === "files" && (
          <>
            <div className="mx-1.5 h-4 w-px bg-border" />
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-pressed={hideTests}
                    aria-label={testToggleLabel}
                    className={
                      hideTests
                        ? "bg-secondary text-foreground hover:bg-secondary"
                        : "text-muted-foreground"
                    }
                    onClick={toggleHideTests}
                  />
                }
              >
                {hideTests ? <FlaskConicalOffIcon /> : <FlaskConicalIcon />}
              </TooltipTrigger>
              <TooltipContent>{testToggleLabel}</TooltipContent>
            </Tooltip>
          </>
        )}
        <div className="ml-auto flex shrink-0 items-center">
          <Reviewers botId={botId} pull={pull} />
        </div>
      </div>

      {/* Each tab keeps its own scroll while the pane is open, so a hidden tab stays mounted. */}
      <ScrollArea className={`min-h-0 flex-1 ${tab === "description" ? "" : "hidden"}`}>
        <div className={`px-3 pt-1 pb-4 text-sm ${HANGING_LISTS}`}>
          {pull.author !== undefined && pull.createdAt !== undefined && (
            <div className="mb-3 flex items-center gap-1.5 text-[0.8125rem]">
              <Avatar person={pull.author} size={16} />
              <span className="font-medium">{pull.author.login}</span>
              <span className="text-muted-foreground">· opened {openedAgo(pull.createdAt)}</span>
            </div>
          )}
          {pull.body.trim() === "" ? (
            <p className="text-muted-foreground">No description.</p>
          ) : (
            <Markdown botId={botId} references={NO_REFERENCES} fromGitHub>
              {pull.body}
            </Markdown>
          )}
        </div>
      </ScrollArea>
      <ScrollArea className={`min-h-0 flex-1 ${tab === "conversation" ? "" : "hidden"}`}>
        <div className="px-3 pt-1 pb-4">
          <Conversation botId={botId} pull={pull} onJump={jump} />
        </div>
      </ScrollArea>
      <ScrollArea className={`min-h-0 flex-1 ${tab === "files" ? "" : "hidden"}`}>
        <div className="flex flex-col gap-2.5 px-3 pt-1 pb-4">
          {files.map((file) => (
            <FileDiff key={file.path} botId={botId} pull={pull} file={file} />
          ))}
        </div>
        {scrollTarget !== null && tab === "files" && (
          <ScrollTo
            key={scrollTarget.key}
            elementId={scrollTarget.elementId}
            block={scrollTarget.block}
            onDone={() => setScrollTarget(null)}
          />
        )}
      </ScrollArea>

      {/* The operator can not review an own, merged or closed pull request, so it has no footer. */}
      {canReview(pull) && (
        <footer className="flex shrink-0 justify-end gap-2 px-3 pt-3 pb-4">
          <ReviewButtons botId={botId} pull={pull} side="top" />
        </footer>
      )}
    </>
  );
}
