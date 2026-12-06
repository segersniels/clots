import type { BotId, PullRequestRef } from "@clots/contracts";
import { useState, type MouseEvent, type ReactNode } from "react";

import { usePullRequest } from "../pull-requests.ts";
import { PullRequestWindow } from "./PullRequestWindow.tsx";

/**
 * Opens a link to a pull request in the review window. A click with a modifier key opens it on
 * GitHub at once, as in t3code, without the question that other links ask first.
 */
export function PullRequestLink({
  botId,
  pullRef,
  url,
  children,
}: {
  botId: BotId;
  pullRef: PullRequestRef;
  url: string;
  children: ReactNode;
}) {
  const state = usePullRequest(botId, pullRef);
  const [windowOpen, setWindowOpen] = useState(false);

  const open = (event: MouseEvent) => {
    const wantsGitHub = event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;

    // A pull request that the bot's server can not read has no window, so the link asks as other links do.
    if (!wantsGitHub && state.status !== "loaded") {
      return;
    }

    event.preventDefault();
    event.stopPropagation();

    if (wantsGitHub) {
      window.open(url, "_blank", "noopener");

      return;
    }

    setWindowOpen(true);
  };

  return (
    <>
      {/* The link inside is the control. Its click, also from the keyboard, reaches this capture first. */}
      <span onClickCapture={open}>{children}</span>
      {state.status === "loaded" && (
        <PullRequestWindow
          botId={botId}
          pull={state.pull}
          open={windowOpen}
          initialFile={null}
          onOpenChange={setWindowOpen}
        />
      )}
    </>
  );
}
