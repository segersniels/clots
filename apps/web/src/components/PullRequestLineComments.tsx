import { languageOfPath, type PatchRow } from "@clots/client-runtime";
import type { BotId, PullRequest, PullRequestReviewComment } from "@clots/contracts";
import { MessageSquareIcon, Trash2Icon } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

import { client } from "../client.ts";
import { addPendingComment, discardPendingComment, type PendingComment } from "../pull-requests.ts";
import { addSentMessage, confirmSentMessage, dropSentMessage } from "../sent-messages.ts";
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

/**
 * Builds the message to the bot: the operator's text, then a link to the pull request with the
 * place of the lines, then the lines themselves.
 */
const agentMessage = (
  pull: PullRequest,
  path: string,
  selected: ReadonlyArray<PatchRow>,
  text: string,
) => {
  const first = positionOf(selected[0]!).line;
  const last = positionOf(selected.at(-1)!).line;
  const place = first === last ? `${path}:${first}` : `${path}:${first}-${last}`;
  const code = selected.map((row) => row.text).join("\n");

  return [
    text,
    "",
    `[${pull.ref.owner}/${pull.ref.repo} #${pull.ref.number}](${pull.url}) \`${place}\``,
    `\`\`\`${languageOfPath(path)}`,
    code,
    "```",
  ].join("\n");
};

/**
 * Writes a comment on the selected lines. It adds the comment to the next review, or sends it to the
 * bot with the lines. A pull request that the operator can not review only goes to the bot.
 */
export function CommentBox({
  botId,
  pull,
  path,
  selected,
  onDone,
  onSentToAgent,
}: {
  botId: BotId;
  pull: PullRequest;
  path: string;
  selected: ReadonlyArray<PatchRow>;
  onDone: () => void;
  onSentToAgent: () => void;
}) {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reviews = canReview(pull);
  const ready = !sending && text.trim() !== "";

  const addToReview = () => {
    addPendingComment(pull.ref, commentOn(path, selected, text.trim()));
    onDone();
  };

  const addToAgent = async () => {
    const id = crypto.randomUUID();
    const message = agentMessage(pull, path, selected, text.trim());
    setSending(true);
    setError(null);
    addSentMessage({ id, botId, text: message, createdAt: Date.now(), files: [], stored: false });

    try {
      await client.sendMessage(botId, id, message);
    } catch (failure) {
      dropSentMessage(id);
      setSending(false);
      setError((failure as Error).message ?? "The message did not send.");

      return;
    }

    confirmSentMessage(botId, id);
    onSentToAgent();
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
            // Escape closes only the box, not the window around it.
            if (event.key === "Escape") {
              event.stopPropagation();
              onDone();

              return;
            }

            if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && ready) {
              if (reviews) {
                addToReview();
              } else {
                void addToAgent();
              }
            }
          }}
        />
        {error !== null && <p className="text-xs text-destructive">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={onDone}>
            Cancel
          </Button>
          <Button
            variant={reviews ? "outline" : "default"}
            size="sm"
            disabled={!ready}
            onClick={() => void addToAgent()}
          >
            Add to agent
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
