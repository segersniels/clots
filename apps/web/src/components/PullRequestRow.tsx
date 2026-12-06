import type { BotId, PullRequestRef } from "@clots/contracts";
import { ChevronDownIcon, FileIcon, GitPullRequestIcon } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";

import { usePullRequest } from "../pull-requests.ts";
import { Collapse } from "./Collapse.tsx";
import { Markdown } from "./Markdown.tsx";
import {
  ChecksIcon,
  DiffStat,
  HANGING_LISTS,
  NO_REFERENCES,
  ReviewButtons,
  ReviewDone,
  shownFiles,
  useHideTests,
} from "./PullRequestParts.tsx";
import { Avatar } from "./PullRequestThread.tsx";
import { PullRequestWindow } from "./PullRequestWindow.tsx";

/**
 * Shows a pull request that a bot named, under its reply. The chevron opens the description, the
 * files and the review buttons in place. A click on the rest opens the review window.
 */
export function PullRequestRow({ botId, pullRef }: { botId: BotId; pullRef: PullRequestRef }) {
  const state = usePullRequest(botId, pullRef);
  const [hideTests] = useHideTests();
  const [expanded, setExpanded] = useState(false);
  const [windowOpen, setWindowOpen] = useState(false);
  const [openFile, setOpenFile] = useState<string | null>(null);

  // A server without the call, or a pull request that GitHub does not show, keeps only the link in the reply.
  if (state.status !== "loaded") {
    return null;
  }

  const { pull } = state;
  const { files, additions, deletions } = shownFiles(pull, hideTests);

  const openWindow = (path: string | null) => {
    setOpenFile(path);
    setWindowOpen(true);
  };

  return (
    <div className="w-full max-w-[min(100%,560px)] rounded-xl bg-muted/60 transition-opacity duration-200 ease-out starting:opacity-0">
      <div className="flex items-center gap-1 pr-2">
        <Button
          variant="ghost"
          className="h-auto min-w-0 flex-1 justify-start gap-3 rounded-xl px-3 py-2.5 text-left font-normal hover:bg-transparent"
          onClick={() => openWindow(null)}
        >
          <GitPullRequestIcon className="size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium">{pull.title}</span>
            <span className="block truncate text-[0.8125rem] text-muted-foreground">
              {pull.author !== undefined && (
                <>
                  <span className="inline-flex items-center gap-1 align-top text-foreground">
                    <Avatar person={pull.author} size={16} />
                    {pull.author.login}
                  </span>
                  {" · "}
                </>
              )}
              {pull.ref.repo} #{pull.ref.number} · {files.length}{" "}
              {files.length === 1 ? "file" : "files"} ·{" "}
              <DiffStat additions={additions} deletions={deletions} />
            </span>
          </span>
        </Button>
        {/* An open row shows the review in its action row, so the head shows it only while closed. */}
        {pull.viewerReview !== null && !expanded && <ReviewDone review={pull.viewerReview} />}
        <ChecksIcon pull={pull} />
        <Button
          variant="ghost"
          size="icon-sm"
          className="ml-1 rounded-full"
          aria-label={expanded ? "Hide the details" : "Show the details"}
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          <ChevronDownIcon
            className={`transition-transform duration-200 ease-out ${expanded ? "rotate-180" : ""}`}
          />
        </Button>
      </div>

      <Collapse open={expanded} unclipWhenOpen>
        <div className="flex flex-col gap-3 px-3 pb-3">
          {pull.body.trim() !== "" && (
            <div className={`line-clamp-6 text-sm ${HANGING_LISTS}`}>
              <Markdown botId={botId} references={NO_REFERENCES} fromGitHub>
                {pull.body}
              </Markdown>
            </div>
          )}
          <div className="flex flex-col">
            {files.map((file) => (
              <Button
                key={file.path}
                variant="ghost"
                size="sm"
                className="justify-start gap-2 px-1.5 font-normal"
                onClick={() => openWindow(file.path)}
              >
                <FileIcon className="size-3.5 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate text-left">
                  {file.path.split("/").pop()}
                </span>
                <DiffStat additions={file.additions} deletions={file.deletions} />
              </Button>
            ))}
          </div>
          <div className="flex justify-end gap-2">
            <ReviewButtons botId={botId} pull={pull} />
          </div>
        </div>
      </Collapse>

      <PullRequestWindow
        botId={botId}
        pull={pull}
        open={windowOpen}
        initialFile={openFile}
        onOpenChange={setWindowOpen}
      />
    </div>
  );
}
