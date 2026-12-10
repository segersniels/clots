import { formatAge } from "@clots/client-runtime";
import type {
  BotId,
  GitHubPerson,
  PullRequest,
  PullRequestComment,
  PullRequestThread as Thread,
} from "@clots/contracts";
import { ChevronRightIcon } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

import { client } from "../client.ts";
import { writePullRequest } from "../pull-requests.ts";
import { Markdown } from "./Markdown.tsx";
import { NO_REFERENCES } from "./PullRequestParts.tsx";

/** Shows a person's GitHub picture. A deleted account has none, so it shows its first letter. */
export function Avatar({ person, size = 18 }: { person: GitHubPerson; size?: 16 | 18 }) {
  const sizeClass = size === 16 ? "size-4" : "size-[18px]";

  if (person.avatarUrl === "") {
    return (
      <span
        className={`flex ${sizeClass} shrink-0 items-center justify-center rounded-full bg-muted-foreground text-[10px] font-semibold text-background uppercase`}
      >
        {person.login[0]}
      </span>
    );
  }

  return (
    <img
      src={person.avatarUrl}
      alt=""
      loading="lazy"
      decoding="async"
      className={`${sizeClass} shrink-0 rounded-full`}
    />
  );
}

/** Shows who wrote a comment and how long ago, as in the threads and the conversation. */
export function CommentHead({
  author,
  createdAt,
  children,
}: {
  author: GitHubPerson;
  createdAt: number;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-1.5">
      <Avatar person={author} />
      <span className="font-semibold">{author.login}</span>
      {children}
      <span className="text-muted-foreground">· {formatAge(createdAt)}</span>
    </div>
  );
}

function ThreadComment({ botId, comment }: { botId: BotId; comment: PullRequestComment }) {
  return (
    <div className="px-3 pt-2.5 not-first:mt-2.5 not-first:border-t not-first:border-foreground/7">
      <CommentHead author={comment.author} createdAt={comment.createdAt} />
      <div className="mt-0.5 break-words">
        <Markdown botId={botId} references={NO_REFERENCES} fromGitHub>
          {comment.body}
        </Markdown>
      </div>
    </div>
  );
}

/**
 * Replies in a thread. At rest it is a short field, and a focus turns it into the real box with
 * Cancel and Reply. A reply posts at once, and ⌘↩ sends it.
 */
function ReplyBox({ botId, pull, thread }: { botId: BotId; pull: PullRequest; thread: Thread }) {
  const [replying, setReplying] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState<"reply" | "resolve" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = (action: "reply" | "resolve", write: Promise<PullRequest>, after: () => void) => {
    setBusy(action);
    setError(null);
    writePullRequest(pull.ref, write).then(
      () => {
        setBusy(null);
        after();
      },
      (failure: Error) => {
        setBusy(null);
        setError(failure.message);
      },
    );
  };

  const reply = () =>
    run("reply", client.replyToPullRequestThread(botId, pull.ref, thread.id, text.trim()), () => {
      setText("");
      setReplying(false);
    });

  const resolve = () =>
    run("resolve", client.resolvePullRequestThread(botId, pull.ref, thread.id), () => undefined);

  if (!replying) {
    return (
      <div className="flex flex-col gap-1.5 p-3 pt-2.5">
        <div className="flex items-center gap-2">
          <Input
            placeholder="Reply…"
            aria-label="Reply"
            className="h-8 flex-1 rounded-lg border-0 bg-background shadow-none"
            onFocus={() => setReplying(true)}
            readOnly
          />
          <Button variant="ghost" size="sm" disabled={busy !== null} onClick={resolve}>
            Resolve
          </Button>
        </div>
        {error !== null && <p className="text-xs text-destructive">{error}</p>}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2 p-3 pt-2.5">
      <Textarea
        autoFocus
        value={text}
        placeholder="Reply…"
        aria-label="Reply"
        className="min-h-16 resize-none bg-background"
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && text.trim() !== "") {
            reply();
          }
        }}
      />
      {error !== null && <p className="text-xs text-destructive">{error}</p>}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={() => setReplying(false)}>
          Cancel
        </Button>
        <Button size="sm" disabled={text.trim() === "" || busy !== null} onClick={reply}>
          Reply
        </Button>
      </div>
    </div>
  );
}

/**
 * Shows a review thread under its line. A resolved or outdated thread is one row that opens it, and
 * an open thread ends in the reply box.
 */
export function ThreadCard({
  botId,
  pull,
  thread,
}: {
  botId: BotId;
  pull: PullRequest;
  thread: Thread;
}) {
  const closed = thread.resolved || thread.outdated;
  const [shown, setShown] = useState(!closed);

  // A button sizes to its content, so the row takes the card's width minus its 82 px and 10 px margins.
  if (!shown) {
    const count = thread.comments.length;
    const resolver = thread.resolvedBy === null ? "" : ` · ${thread.resolvedBy}`;

    return (
      <Button
        id={`thread-${thread.id}`}
        variant="ghost"
        className="mr-2.5 ml-[82px] flex h-9 w-[calc(100%-92px)] justify-start gap-1.5 rounded-xl bg-muted/50 px-3 font-sans text-[0.8125rem] font-normal"
        onClick={() => setShown(true)}
      >
        <ChevronRightIcon className="size-3.5" />
        {thread.resolved ? "Resolved conversation" : "Outdated"}
        <span className="text-muted-foreground">
          · {count} {count === 1 ? "comment" : "comments"}
          {thread.resolved ? resolver : ""}
        </span>
      </Button>
    );
  }

  return (
    <div
      id={`thread-${thread.id}`}
      className="mr-2.5 ml-[82px] rounded-xl bg-muted font-sans text-[0.8125rem] leading-normal"
    >
      {thread.comments.map((comment) => (
        <ThreadComment key={comment.id} botId={botId} comment={comment} />
      ))}
      {thread.resolved ? (
        <div className="h-2.5" />
      ) : (
        <ReplyBox botId={botId} pull={pull} thread={thread} />
      )}
    </div>
  );
}
