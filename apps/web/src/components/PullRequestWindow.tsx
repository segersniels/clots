import {
  formatAge,
  languageOfPath,
  parsePatch,
  tokenizePatchRows,
  type PatchRow,
} from "@clots/client-runtime";
import type { BotId, PullRequest, PullRequestFile, PullRequestThread } from "@clots/contracts";
import {
  CheckIcon,
  ChevronDownIcon,
  ExternalLinkIcon,
  GitPullRequestIcon,
  MessageCircleIcon,
  XIcon,
} from "lucide-react";
import { useRef, useState, type MouseEvent, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
// oxlint-disable-next-line no-restricted-imports -- The review window has its own layout, like the browser window.
import { Dialog, DialogClose, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useHighlighter } from "@/hooks/use-highlighted-code";
import { useMountEffect } from "@/hooks/use-mount-effect";

import { client } from "../client.ts";
import { loadPullRequest, usePendingComments, writePullRequest } from "../pull-requests.ts";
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

/** What the main area shows: the description, the conversation, or one file. */
type Section =
  | { readonly kind: "description" | "conversation" }
  | { readonly kind: "file"; readonly path: string };

/** A small count, such as the open threads of a file. */
function CountPill({ count }: { count: number }) {
  return (
    <span className="flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-secondary px-1 text-[11px] text-muted-foreground tabular-nums">
      {count}
    </span>
  );
}

const openThreadsOf = (pull: PullRequest, path: string) =>
  pull.threads.filter((thread) => thread.path === path && !thread.resolved && !thread.outdated)
    .length;

/** Says how long ago the pull request opened, in the short form of the comment times. */
const openedAgo = (createdAt: number) => {
  const age = formatAge(createdAt);

  return age === "now" ? "now" : `${age} ago`;
};

/** The class of a row in the left nav. The selected row gets the sidebar fill. */
const navRow = (selected: boolean) =>
  `h-[30px] w-full justify-start gap-2 rounded-lg px-2 text-[0.8125rem] font-normal ${selected ? "bg-sidebar-accent hover:bg-sidebar-accent" : ""}`;

/** Shows the pull request's own number, which opens it on GitHub. */
function GitHubLink({ pull }: { pull: PullRequest }) {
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
  onClose,
}: {
  botId: BotId;
  pull: PullRequest;
  file: PullRequestFile;
  onClose: () => void;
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
    void writePullRequest(
      pull.ref,
      client.setPullRequestFileViewed(botId, pull.ref, file.path, !file.viewed),
    ).catch(() => undefined);

  return (
    <div className="overflow-hidden rounded-xl border">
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
                  onSentToAgent={onClose}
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
    <div className="mx-auto flex max-w-[720px] flex-col gap-2.5">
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

/** Asks GitHub for the pull request again each time the window opens, so it shows new comments. */
function RefreshOnOpen({ botId, pull }: { botId: BotId; pull: PullRequest }) {
  useMountEffect(() => loadPullRequest(botId, pull.ref));

  return null;
}

/**
 * Shows a pull request in a large window: the description, the conversation and each file's diff
 * with its threads. The header approves or requests changes.
 */
export function PullRequestWindow({
  botId,
  pull,
  open,
  initialFile,
  onOpenChange,
}: {
  botId: BotId;
  pull: PullRequest;
  open: boolean;
  initialFile: string | null;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="inset-x-10 inset-y-7 flex w-auto max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-2xl bg-popover p-0 sm:max-w-none"
        style={{ top: 28, left: 40, right: 40, bottom: 28 }}
      >
        <RefreshOnOpen botId={botId} pull={pull} />
        <WindowBody
          botId={botId}
          pull={pull}
          initialFile={initialFile}
          onClose={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  );
}

function WindowBody({
  botId,
  pull,
  initialFile,
  onClose,
}: {
  botId: BotId;
  pull: PullRequest;
  initialFile: string | null;
  onClose: () => void;
}) {
  const [hideTests, toggleHideTests] = useHideTests();
  const { files, hiddenCount } = shownFiles(pull, hideTests);
  const [section, setSection] = useState<Section>(() =>
    initialFile === null ? { kind: "description" } : { kind: "file", path: initialFile },
  );
  const [jumpTo, setJumpTo] = useState<string | null>(null);
  const selectedFile =
    section.kind === "file" ? pull.files.find((file) => file.path === section.path) : undefined;

  const jump = (path: string, threadId: string) => {
    setSection({ kind: "file", path });
    setJumpTo(threadId);
  };

  return (
    <>
      <header className="flex h-[52px] shrink-0 items-center gap-2.5 border-b pr-3 pl-4">
        <GitPullRequestIcon className="size-4 shrink-0 text-muted-foreground" />
        <DialogTitle className="min-w-0 truncate text-sm font-medium">{pull.title}</DialogTitle>
        <GitHubLink pull={pull} />
        <ChecksIcon pull={pull} />
        <div className="ml-auto flex shrink-0 items-center gap-2">
          <Reviewers botId={botId} pull={pull} />
          {pull.reviewers !== undefined && canReview(pull) && (
            <div className="h-4 w-px bg-border" />
          )}
          <ReviewButtons botId={botId} pull={pull} />
          <DialogClose render={<Button variant="ghost" size="icon-sm" aria-label="Close" />}>
            <XIcon />
          </DialogClose>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        <ScrollArea className="w-64 shrink-0 border-r">
          <nav className="flex flex-col gap-0.5 p-3">
            <Button
              variant="ghost"
              className={navRow(section.kind === "description")}
              onClick={() => setSection({ kind: "description" })}
            >
              Description
            </Button>
            <Button
              variant="ghost"
              className={navRow(section.kind === "conversation")}
              onClick={() => setSection({ kind: "conversation" })}
            >
              <span className="flex-1 text-left">Conversation</span>
              <CountPill count={pull.conversation.length} />
            </Button>
            <div className="mt-3 mb-1 flex items-center justify-between pl-2">
              <span className="text-[0.8125rem] text-muted-foreground">Files</span>
              <Button
                variant="ghost"
                aria-pressed={hideTests}
                className={`h-6 px-2 text-xs font-medium ${hideTests ? "bg-secondary text-foreground hover:bg-secondary" : "text-muted-foreground"}`}
                onClick={toggleHideTests}
              >
                {hideTests ? "Show tests" : "Hide tests"}
              </Button>
            </div>
            {files.map((file) => {
              const openThreads = openThreadsOf(pull, file.path);

              return (
                <Button
                  key={file.path}
                  variant="ghost"
                  title={file.path}
                  className={navRow(section.kind === "file" && section.path === file.path)}
                  onClick={() => setSection({ kind: "file", path: file.path })}
                >
                  <span className="flex w-3 shrink-0 justify-center">
                    {file.viewed && <CheckIcon className="size-3 text-success" />}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-left">
                    {file.path.split("/").pop()}
                  </span>
                  {openThreads > 0 && <CountPill count={openThreads} />}
                  <DiffStat additions={file.additions} deletions={file.deletions} />
                </Button>
              );
            })}
            {hiddenCount > 0 && (
              <p className="mt-1 pl-2 text-xs text-muted-foreground">
                {hiddenCount} test {hiddenCount === 1 ? "file" : "files"} hidden
              </p>
            )}
          </nav>
        </ScrollArea>

        <ScrollArea className="min-w-0 flex-1">
          <div className="p-6">
            <MainSection
              key={section.kind === "file" ? section.path : section.kind}
              section={section}
              jumpTo={jumpTo}
              onJumped={() => setJumpTo(null)}
            >
              {section.kind === "description" && (
                <div className={`mx-auto max-w-[720px] text-sm ${HANGING_LISTS}`}>
                  {pull.author !== undefined && pull.createdAt !== undefined && (
                    <div className="mb-3 flex items-center gap-1.5 text-[0.8125rem]">
                      <Avatar person={pull.author} size={16} />
                      <span className="font-medium">{pull.author.login}</span>
                      <span className="text-muted-foreground">
                        · opened {openedAgo(pull.createdAt)}
                      </span>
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
              )}
              {section.kind === "conversation" && (
                <Conversation botId={botId} pull={pull} onJump={jump} />
              )}
              {selectedFile !== undefined && (
                <FileDiff
                  key={selectedFile.path}
                  botId={botId}
                  pull={pull}
                  file={selectedFile}
                  onClose={onClose}
                />
              )}
            </MainSection>
          </div>
        </ScrollArea>
      </div>
    </>
  );
}

/** Holds the shown section. A jump from the conversation scrolls to its thread once the file shows. */
function MainSection({
  jumpTo,
  onJumped,
  children,
}: {
  section: Section;
  jumpTo: string | null;
  onJumped: () => void;
  children: ReactNode;
}) {
  useMountEffect(() => {
    if (jumpTo === null) {
      return;
    }

    const frame = requestAnimationFrame(() => {
      document.getElementById(`thread-${jumpTo}`)?.scrollIntoView({ block: "center" });
      onJumped();
    });

    return () => cancelAnimationFrame(frame);
  });

  return children;
}
