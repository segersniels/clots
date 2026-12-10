import { isTestFile, knownNames, makeStore } from "@clots/client-runtime";
import type { BotId, PullRequestFileSummary, PullRequestSummary } from "@clots/contracts";
import { CheckIcon, CircleCheckIcon, CircleXIcon, LoaderCircleIcon } from "lucide-react";
import { useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { readPaneOpen, savePaneOpen } from "@/lib/pane-width";

import { useStore } from "../client.ts";
import { sendReview, usePendingComments } from "../pull-requests.ts";

/** GitHub text names no clots skills or bots, so its markdown shows no chips. */
export const NO_REFERENCES = { known: knownNames([], []), bots: [] };

/** Lets a wrapped list line hang under the text of its item, not under its bullet. */
export const HANGING_LISTS = "[&_ol]:list-outside [&_ol]:ps-5 [&_ul]:list-outside [&_ul]:ps-5";

/** Keeps the Hide tests choice on this device. */
const HIDE_TESTS_KEY = "clots.prHideTests";

/** Holds the Hide tests choice, so the row and the pane of a pull request change together. */
const hideTestsStore = makeStore(readPaneOpen(HIDE_TESTS_KEY));

/** Follows the Hide tests choice, which this device keeps for every pull request. */
export function useHideTests() {
  const hideTests = useStore(hideTestsStore);

  const toggle = () => {
    savePaneOpen(HIDE_TESTS_KEY, !hideTests);
    hideTestsStore.set(() => !hideTests);
  };

  return [hideTests, toggle] as const;
}

/** Lists the files that show, and their totals, with or without the test files. */
export const shownFiles = <File extends PullRequestFileSummary>(
  pull: { readonly files: ReadonlyArray<File> },
  hideTests: boolean,
) => {
  const files = hideTests ? pull.files.filter((file) => !isTestFile(file.path)) : pull.files;

  return {
    files,
    hiddenCount: pull.files.length - files.length,
    additions: files.reduce((sum, file) => sum + file.additions, 0),
    deletions: files.reduce((sum, file) => sum + file.deletions, 0),
  };
};

/** Shows the lines that a change adds and removes, in the diff colors. */
export function DiffStat({ additions, deletions }: { additions: number; deletions: number }) {
  return (
    <span className="shrink-0 tabular-nums">
      <span className="text-diff-add-foreground">+{additions}</span>{" "}
      <span className="text-diff-del-foreground">−{deletions}</span>
    </span>
  );
}

const CHECKS = {
  passed: { Icon: CircleCheckIcon, label: "Checks passed", className: "text-success" },
  failed: { Icon: CircleXIcon, label: "Checks failed", className: "text-destructive" },
  running: {
    Icon: LoaderCircleIcon,
    label: "Checks running",
    className: "text-muted-foreground motion-safe:animate-spin",
  },
} as const;

/** Shows the state of the checks as one icon, or a Merged pill once the pull request is in. */
export function ChecksIcon({ pull }: { pull: PullRequestSummary }) {
  if (pull.state === "merged") {
    return (
      <span className="shrink-0 rounded-full bg-secondary px-2 py-0.5 text-xs font-medium text-muted-foreground">
        Merged
      </span>
    );
  }

  if (pull.checks === null) {
    return null;
  }

  const { Icon, label, className } = CHECKS[pull.checks];

  return (
    <Tooltip>
      <TooltipTrigger
        render={<span role="img" aria-label={label} className="flex shrink-0 items-center" />}
      >
        <Icon className={`size-4 ${className}`} />
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/** GitHub does not let the operator review their own pull request, nor one that is merged or closed. */
export const canReview = (pull: PullRequestSummary) =>
  pull.state === "open" && !pull.viewerIsAuthor;

/** Shows the operator's own review, in place of the button that sent it. */
export function ReviewDone({ review }: { review: "approved" | "changes_requested" }) {
  if (review === "approved") {
    return (
      <span className="flex h-7 shrink-0 items-center gap-1.5 px-2.5 text-[0.8125rem] font-medium text-success">
        <CheckIcon className="size-3.5" />
        You approved
      </span>
    );
  }

  return (
    <span className="flex h-7 shrink-0 items-center px-2.5 text-[0.8125rem] font-medium text-destructive">
      You requested changes
    </span>
  );
}

const REVIEWS = {
  approve: {
    title: "Approve this pull request",
    titleWithComments: "Approve with",
    placeholder: "Add a comment (optional)",
    send: "Approve",
  },
  request_changes: {
    title: "Request changes",
    titleWithComments: "Request changes with",
    placeholder: "What needs to change?",
    send: "Request changes",
  },
  comment: {
    title: "Send",
    titleWithComments: "Send",
    placeholder: "Add a comment (optional)",
    send: "Send",
  },
} as const;

/** Counts the pending comments in words, such as "1 comment" or "2 comments". */
const commentCount = (count: number) => `${count} ${count === 1 ? "comment" : "comments"}`;

/**
 * Sends a review from a popover under its button: an approval, a request for changes, or only the
 * pending line comments. The pending comments go with each of them. The text stays while the popover
 * closes, until the view closes. A failed send keeps it open with GitHub's message.
 */
function ReviewButton({
  botId,
  pull,
  event,
  pending,
  side,
}: {
  botId: BotId;
  pull: PullRequestSummary;
  event: "approve" | "request_changes" | "comment";
  pending: number;
  side: "top" | "bottom";
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const review = REVIEWS[event];
  const approves = event === "approve";
  const title = pending > 0 ? `${review.titleWithComments} ${commentCount(pending)}` : review.title;
  // GitHub needs a reason to request changes.
  const ready = !sending && (event !== "request_changes" || text.trim() !== "");

  const send = () => {
    setSending(true);
    setError(null);
    sendReview(botId, pull.ref, event, text.trim()).then(
      () => {
        setSending(false);
        setOpen(false);
        setText("");
      },
      (failure: Error) => {
        setSending(false);
        setError(failure.message);
        // The disabled send button lost the focus, so Escape would close more than the popover.
        box.current?.focus();
      },
    );
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button variant={approves ? "default" : "secondary"} size="sm" className="shrink-0" />
        }
      >
        {approves && <CheckIcon />}
        {event === "comment" ? `Send ${commentCount(pending)}` : review.send}
      </PopoverTrigger>
      <PopoverContent side={side} align="end" className="w-85">
        <PopoverTitle>{title}</PopoverTitle>
        <Textarea
          ref={box}
          className="resize-none"
          value={text}
          placeholder={review.placeholder}
          aria-label={title}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && ready) {
              send();
            }
          }}
        />
        {error !== null && <p className="text-xs text-destructive">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button size="sm" disabled={!ready} onClick={send}>
            {approves && <CheckIcon />}
            {review.send}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

/**
 * Shows Request changes and Approve, or the operator's own review in place of the button that sent it.
 * Pending line comments add a button that sends only them, which GitHub allows after a review too.
 */
export function ReviewButtons({
  botId,
  pull,
  side = "bottom",
}: {
  botId: BotId;
  pull: PullRequestSummary;
  /** Where the popovers open. Buttons at the foot of a pane open them upward. */
  side?: "top" | "bottom";
}) {
  const pending = usePendingComments(pull.ref).length;

  if (!canReview(pull)) {
    return null;
  }

  return (
    <>
      {pending > 0 && (
        <ReviewButton botId={botId} pull={pull} event="comment" pending={pending} side={side} />
      )}
      {pull.viewerReview === "changes_requested" ? (
        <ReviewDone review="changes_requested" />
      ) : (
        <ReviewButton
          botId={botId}
          pull={pull}
          event="request_changes"
          pending={pending}
          side={side}
        />
      )}
      {pull.viewerReview === "approved" ? (
        <ReviewDone review="approved" />
      ) : (
        <ReviewButton botId={botId} pull={pull} event="approve" pending={pending} side={side} />
      )}
    </>
  );
}
