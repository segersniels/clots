import { byRecent } from "@clots/client-runtime";
import { useNavigate } from "@tanstack/react-router";
import { useEffectEvent } from "react";

import { client, useStore } from "@/client.ts";
import { useMountEffect } from "@/hooks/use-mount-effect";

/** The shortcuts use Command on a Mac and Control elsewhere. */
const ON_MAC = navigator.userAgent.includes("Mac");

/** One row of a result list. The keys and the pointer both highlight it. */
export const ROW =
  "group flex min-h-11 cursor-default items-center gap-3 rounded-[14px] px-3 py-2 outline-none select-none data-highlighted:bg-[#ececed] dark:data-highlighted:bg-[#2a2a2d]";

/** What the search can do besides opening a bot. The sidebar owns the dialogs and menus that these open. */
export interface SearchCommands {
  newBot: (name?: string) => void;
  newProject: () => void;
  checkForUpdates: () => void;
  openAccount: () => void;
}

/**
 * Opens the search with ⌘K or ⌘F, the New dialog with ⌘N, and the first nine bots of the search with
 * ⌘1 to ⌘9, in the order of their last message. The bot shortcuts work while the search is closed too.
 */
export function useSearchShortcuts({
  onToggle,
  onNew,
  onBotOpened,
}: {
  onToggle: () => void;
  onNew: () => void;
  onBotOpened: () => void;
}) {
  const navigate = useNavigate();
  const bots = useStore(client.bots);

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (!(ON_MAC ? event.metaKey : event.ctrlKey) || event.shiftKey || event.altKey) {
      return;
    }

    const key = event.key.toLowerCase();

    if (key === "k" || key === "f") {
      event.preventDefault();
      onToggle();

      return;
    }

    if (key === "n") {
      event.preventDefault();
      onNew();

      return;
    }

    const place = Number(event.key);
    const bot = Number.isInteger(place) && place >= 1 ? byRecent(bots)[place - 1] : undefined;

    if (bot === undefined) {
      return;
    }

    event.preventDefault();
    void navigate({ to: "/bots/$botId", params: { botId: bot.id } });
    onBotOpened();
  });

  useMountEffect(() => {
    const listener = (event: KeyboardEvent) => onKeyDown(event);
    window.addEventListener("keydown", listener);

    return () => window.removeEventListener("keydown", listener);
  });
}
