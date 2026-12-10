import type { BotId, PullRequestRef } from "@clots/contracts";
import type { MouseEvent, ReactNode } from "react";

import { openPullRequest, usePullRequestSummary } from "../pull-requests.ts";

/**
 * Opens a link to a pull request in the right pane. A click with a modifier key opens it on GitHub
 * at once, as in t3code, without the question that other links ask first.
 */
export function PullRequestLink({
  botId,
  pullRef,
  url,
  file = null,
  children,
}: {
  botId: BotId;
  pullRef: PullRequestRef;
  url: string;
  /** The file that the pane opens at, for a link to lines of it. */
  file?: string | null;
  children: ReactNode;
}) {
  const state = usePullRequestSummary(botId, pullRef);

  const open = (event: MouseEvent) => {
    const wantsGitHub = event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;

    // A pull request that the bot's server can not read has no pane, so the link asks as other links do.
    if (!wantsGitHub && state.status !== "loaded") {
      return;
    }

    event.preventDefault();
    event.stopPropagation();

    if (wantsGitHub) {
      window.open(url, "_blank", "noopener");

      return;
    }

    openPullRequest(botId, pullRef, file);
  };

  // The link inside is the control. Its click, also from the keyboard, reaches this capture first.
  return <span onClickCapture={open}>{children}</span>;
}
