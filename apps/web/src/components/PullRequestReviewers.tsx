import type { BotId, GitHubPerson, PullRequest, PullRequestReviewer } from "@clots/contracts";
import { SearchIcon, UserPlusIcon } from "lucide-react";
import { useState, type CSSProperties } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useMountEffect } from "@/hooks/use-mount-effect";

import { client } from "../client.ts";
import { writePullRequest } from "../pull-requests.ts";
import { Avatar } from "./PullRequestThread.tsx";

const STATE_COLORS = {
  approved: "var(--success)",
  changes_requested: "var(--destructive)",
} as const;

/**
 * Draws a reviewer's verdict as a ring that does not change the avatar's size. Without a verdict, the
 * ring has the window's color, so it cuts the avatar out of the one before it. A verdict on an earlier
 * commit fades into the window's color.
 */
const ringOf = ({ state, stale }: PullRequestReviewer): CSSProperties => {
  if (state === null) {
    return { boxShadow: "0 0 0 1.5px var(--popover)" };
  }

  const color = stale
    ? `color-mix(in oklab, ${STATE_COLORS[state]} 45%, var(--popover))`
    : STATE_COLORS[state];

  return { boxShadow: `0 0 0 1.5px ${color}` };
};

/** Says what a reviewer did, for the tooltip and the screen reader. */
const labelOf = ({ person, state, stale }: PullRequestReviewer) => {
  if (state === "approved") {
    return stale ? `${person.login} approved an earlier commit` : `${person.login} approved`;
  }

  if (state === "changes_requested") {
    return stale
      ? `${person.login} requested changes on an earlier commit`
      : `${person.login} requested changes`;
  }

  return `Waiting for ${person.login}`;
};

/** Shows the reviewers as a stack of small avatars, each ringed by its verdict. */
function ReviewerStack({ reviewers }: { reviewers: ReadonlyArray<PullRequestReviewer> }) {
  return (
    <div className="flex items-center">
      {reviewers.map((reviewer) => (
        <Tooltip key={reviewer.person.login}>
          <TooltipTrigger
            render={
              <span
                role="img"
                aria-label={labelOf(reviewer)}
                style={ringOf(reviewer)}
                className="relative rounded-full not-first:-ml-1"
              />
            }
          >
            <Avatar person={reviewer.person} size={16} />
          </TooltipTrigger>
          <TooltipContent>{labelOf(reviewer)}</TooltipContent>
        </Tooltip>
      ))}
    </div>
  );
}

/**
 * Lists the people with access who are not in the stack yet. Arrow keys move the highlight, and
 * Enter or a click asks the person at once.
 */
function RequestList({
  botId,
  pull,
  onRequested,
}: {
  botId: BotId;
  pull: PullRequest;
  onRequested: () => void;
}) {
  const [candidates, setCandidates] = useState<ReadonlyArray<GitHubPerson> | null>(null);
  const [query, setQuery] = useState("");
  const [highlighted, setHighlighted] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [requesting, setRequesting] = useState(false);

  useMountEffect(() => {
    let cancelled = false;
    client.listPullRequestReviewerCandidates(botId, pull.ref).then(
      (people) => !cancelled && setCandidates(people),
      (failure: { message?: string }) => {
        if (cancelled) {
          return;
        }

        setCandidates([]);
        setError(failure.message ?? "GitHub did not list the people with access.");
      },
    );

    return () => {
      cancelled = true;
    };
  });

  const inStack = new Set(pull.reviewers?.map((reviewer) => reviewer.person.login));
  const needle = query.trim().toLowerCase();
  const shown = (candidates ?? []).filter(
    (person) => !inStack.has(person.login) && person.login.toLowerCase().includes(needle),
  );
  const current = Math.min(highlighted, shown.length - 1);

  const request = (person: GitHubPerson) => {
    setRequesting(true);
    setError(null);
    writePullRequest(
      pull.ref,
      client.requestPullRequestReviewer(botId, pull.ref, person.login),
    ).then(onRequested, (failure: Error) => {
      setRequesting(false);
      setError(failure.message);
    });
  };

  return (
    <>
      <div className="flex h-10 items-center gap-2 border-b px-2.5">
        <SearchIcon className="size-4 shrink-0 text-muted-foreground" />
        <Input
          autoFocus
          value={query}
          placeholder="Search people with access"
          aria-label="Search people with access"
          className="h-auto border-0 bg-transparent p-0 text-sm shadow-none focus-visible:ring-0 dark:bg-transparent"
          onChange={(event) => {
            setQuery(event.target.value);
            setHighlighted(0);
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") {
              event.preventDefault();
              setHighlighted(Math.min(current + 1, shown.length - 1));
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              setHighlighted(Math.max(current - 1, 0));
            } else if (event.key === "Enter" && shown[current] !== undefined && !requesting) {
              request(shown[current]);
            }
          }}
        />
      </div>
      <div role="listbox" aria-label="People with access" className="flex flex-col gap-0.5 p-1.5">
        {candidates !== null && shown.length === 0 && error === null && (
          <p className="px-2 py-1.5 text-sm text-muted-foreground">Nobody else to ask</p>
        )}
        {shown.map((person, index) => (
          <Button
            key={person.login}
            role="option"
            aria-selected={index === current}
            variant="ghost"
            disabled={requesting}
            className={`h-8 justify-start gap-2 rounded-lg px-2 text-sm font-normal ${index === current ? "bg-secondary hover:bg-secondary" : ""}`}
            onMouseEnter={() => setHighlighted(index)}
            onClick={() => request(person)}
          >
            <Avatar person={person} />
            {person.login}
          </Button>
        ))}
        {error !== null && <p className="px-2 pb-1 text-xs text-destructive">{error}</p>}
      </div>
    </>
  );
}

/**
 * Shows who reviews the pull request, and asks another person to review it. An older server sends
 * no reviewers, so it shows neither.
 */
export function Reviewers({ botId, pull }: { botId: BotId; pull: PullRequest }) {
  const [open, setOpen] = useState(false);

  if (pull.reviewers === undefined) {
    return null;
  }

  return (
    <>
      {pull.reviewers.length > 0 && <ReviewerStack reviewers={pull.reviewers} />}
      <Popover open={open} onOpenChange={setOpen}>
        <Tooltip>
          <TooltipTrigger
            render={
              <PopoverTrigger
                render={<Button variant="ghost" size="icon-sm" aria-label="Request a reviewer" />}
              />
            }
          >
            <UserPlusIcon />
          </TooltipTrigger>
          <TooltipContent>Request a reviewer</TooltipContent>
        </Tooltip>
        <PopoverContent className="w-64 gap-0 p-0">
          <RequestList botId={botId} pull={pull} onRequested={() => setOpen(false)} />
        </PopoverContent>
      </Popover>
    </>
  );
}
