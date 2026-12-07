import type { PatchRow } from "@clots/client-runtime";
import type { BotId, PullRequest, PullRequestReviewComment } from "@clots/contracts";
import { MessageSquareIcon, Trash2Icon } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

import {
  addPendingComment,
  discardPendingComment,
  queueChatInsert,
  type PendingComment,
} from "../pull-requests.ts";
import { Markdown } from "./Markdown.tsx";
import { canReview, NO_REFERENCES } from "./PullRequestParts.tsx";

/** Finds where a row sits for GitHub: a deleted line on the old side, every other line on the new side. */
export const positionOf = (row: PatchRow) =>
  row.kind === "del"
    ? { line: row.oldLine ?? 0, side: "LEFT" as const }
    : { line: row.newLine ?? 0, side: "RIGHT" as const };

/** Builds the review comment for the selected rows, which end on the last one. */
const commentOn = (path: string, selected: ReadonlyArray<PatchRow>, body: string) => {
  const end = positionOf(selected.at(-1)!);
  const start = positionOf(selected[0]!);
  const comment: PullRequestReviewComment = { path, ...end, body };

  return selected.length === 1
    ? comment
    : { ...comment, startLine: start.line, startSide: start.side };
};

/** Hashes a file path as GitHub does in the anchor of a file in a pull request, `#diff-<sha256>`. */
const diffAnchorOf = async (path: string) => {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(path));

  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
};

/**
 * Builds the chips that Add to chat puts in the composer: the pull request, and the selected lines
 * as a link to them on GitHub. Claude reads the path and the lines, and can open the code itself.
 */
const chatInsertOf = async (
  pull: PullRequest,
  path: string,
  selected: ReadonlyArray<PatchRow>,
  comment: string,
) => {
  const start = positionOf(selected[0]!);
  const end = positionOf(selected.at(-1)!);
  const lines = start.line === end.line ? `${start.line}` : `${start.line}-${end.line}`;
  const mark = (position: typeof start) =>
    `${position.side === "LEFT" ? "L" : "R"}${position.line}`;
  const range = start.line === end.line ? mark(start) : `${mark(start)}-${mark(end)}`;

  return {
    pull: { text: `#${pull.ref.number}`, href: pull.url },
    lines: {
      text: `#${pull.ref.number} ${path}:${lines}`,
      href: `${pull.url}/files#diff-${await diffAnchorOf(path)}${range}`,
    },
    comment,
  };
};

/**
 * Writes a comment on the selected lines. It adds the comment to the next review, or puts it in the
 * chat composer after a chip of the lines, to go with the next message. A pull request that the
 * operator can not review only goes to the chat.
 */
export function CommentBox({
  botId,
  pull,
  path,
  selected,
  onDone,
}: {
  botId: BotId;
  pull: PullRequest;
  path: string;
  selected: ReadonlyArray<PatchRow>;
  onDone: () => void;
}) {
  const [text, setText] = useState("");
  const reviews = canReview(pull);
  const ready = text.trim() !== "";

  const addToReview = () => {
    addPendingComment(pull.ref, commentOn(path, selected, text.trim()));
    onDone();
  };

  const addToChat = async () => {
    queueChatInsert(botId, await chatInsertOf(pull, path, selected, text.trim()));
    onDone();
  };

  return (
    <div className="py-2">
      <div className="mr-2.5 ml-[82px] flex flex-col gap-2 rounded-xl bg-muted p-3 font-sans text-[0.8125rem]">
        <Textarea
          autoFocus
          value={text}
          placeholder="Add a comment…"
          aria-label="Comment on the selected lines"
          className="min-h-16 resize-none bg-background"
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            // Escape closes only the box, not the pane around it.
            if (event.key === "Escape") {
              event.stopPropagation();
              onDone();

              return;
            }

            if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && ready) {
              if (reviews) {
                addToReview();
              } else {
                void addToChat();
              }
            }
          }}
        />
        <div className="flex justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={onDone}>
            Cancel
          </Button>
          <Button
            variant={reviews ? "outline" : "default"}
            size="sm"
            disabled={!ready}
            onClick={() => void addToChat()}
          >
            Add to chat
          </Button>
          {reviews && (
            <Button size="sm" disabled={!ready} onClick={addToReview}>
              Add to review
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

/** Shows a comment that waits for the next review, with a button that discards it. */
export function PendingCard({
  botId,
  pull,
  comment,
}: {
  botId: BotId;
  pull: PullRequest;
  comment: PendingComment;
}) {
  return (
    <div className="py-2">
      <div className="mr-2.5 ml-[82px] rounded-xl bg-muted/50 px-3 pt-1.5 pb-2.5 font-sans text-[0.8125rem] leading-normal">
        <div className="flex h-6 items-center gap-1.5 text-muted-foreground">
          <MessageSquareIcon className="size-3.5" />
          Pending
          <Button
            variant="ghost"
            size="icon-xs"
            className="ml-auto"
            aria-label="Discard comment"
            onClick={() => discardPendingComment(pull.ref, comment.id)}
          >
            <Trash2Icon />
          </Button>
        </div>
        <div className="mt-0.5 break-words">
          <Markdown botId={botId} references={NO_REFERENCES}>
            {comment.body}
          </Markdown>
        </div>
      </div>
    </div>
  );
}
