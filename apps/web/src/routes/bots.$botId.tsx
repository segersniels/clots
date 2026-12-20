import { Character } from "@clots/character";
import type { BotId } from "@clots/contracts";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeftIcon } from "lucide-react";
import { lazy, Suspense, useRef, useState, type TransitionEvent } from "react";
import { usePanelRef, type PanelSize } from "react-resizable-panels";

import { Button } from "@/components/ui/button";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import { Spinner } from "@/components/ui/spinner";
import { useMediaQuery } from "@/hooks/use-media-query";
import { useMountEffect } from "@/hooks/use-mount-effect";
import { takeCreatedBot } from "@/lib/created-bot";
import { saveLastBot } from "@/lib/last-bot";
import { screenRequest } from "@/lib/screen-request";
import { readPaneOpen, readPaneWidth, savePaneOpen, savePaneWidth } from "@/lib/pane-width";

import { client, useStore } from "../client.ts";
import {
  closePullRequest,
  openPullRequestNow,
  useOpenPullRequest,
  type OpenPullRequest,
} from "../pull-requests.ts";
import { Chat } from "../components/Chat.tsx";

/** Loads the pull request pane, with its diff and review UI, apart from the initial chat load. */
const loadPullRequestPane = () =>
  import("../components/PullRequestPane.tsx").then((module) => ({
    default: module.PullRequestPane,
  }));

/** Loads the details pane, with its browser, skills, routines and model selectors, apart from the initial chat load. */
const loadBotDetailsPane = () =>
  import("../components/BotDetailsPane.tsx").then((module) => ({
    default: module.BotDetailsPane,
  }));

const PullRequestPane = lazy(loadPullRequestPane);
const BotDetailsPane = lazy(loadBotDetailsPane);

/** Shows in the column while the chunk of a pane loads, so a pane that opens on a slow link is not an empty column. */
const paneLoading = (
  <div className="flex flex-1 items-center justify-center">
    <Spinner className="text-muted-foreground motion-reduce:animate-none" />
  </div>
);

export const Route = createFileRoute("/bots/$botId")({
  component: BotPage,
  // A search result names the message to open the thread at, and its place in the thread.
  validateSearch: (search: Record<string, unknown>): { message?: string; at?: number } =>
    typeof search.message === "string" && typeof search.at === "number"
      ? { message: search.message, at: search.at }
      : {},
});

/** The width of the details pane in pixels until the operator drags its divider. */
const DEFAULT_DETAILS_WIDTH = 288;

/** The storage key of the details pane width that the operator chose. */
const DETAILS_WIDTH_KEY = "clots.detailsWidth";

/** The storage key of whether the operator left the details pane open. */
const DETAILS_OPEN_KEY = "clots.detailsOpen";

/** The width of the pull request pane in pixels until the operator drags its divider. */
const DEFAULT_PULL_WIDTH = 640;

/** The storage key of the pull request pane width that the operator chose. */
const PULL_WIDTH_KEY = "clots.prWidth";

/** The width limits of each right pane. A diff needs more room than the details. */
const PANE_LIMITS = {
  details: { min: 256, max: 560, defaultWidth: DEFAULT_DETAILS_WIDTH, key: DETAILS_WIDTH_KEY },
  pull: { min: 480, max: 960, defaultWidth: DEFAULT_PULL_WIDTH, key: PULL_WIDTH_KEY },
} as const;

/** What the right column shows. One pane shows at a time. */
type Pane = keyof typeof PANE_LIMITS;

/** The window width from which the details pane is a column beside the chat. It matches the Tailwind `lg` breakpoint. */
const WIDE_WINDOW = "(min-width: 64rem)";

/** The transitions that slide the details pane over the chat on a narrow window. */
const SLIDE_TRANSITIONS = ["translate", "opacity"];

/**
 * Reads the open bot: when it opens, and when a turn ends while it is open. A turn that ends in the
 * open conversation is read, even when the server missed the view and marked the bot. A bot that the
 * operator marks unread keeps the mark, because its status does not change.
 */
function ReadOpenBot({ botId }: { botId: BotId }) {
  useMountEffect(() => {
    saveLastBot(botId);

    const openBot = () => client.bots.get().find((candidate) => candidate.id === botId);
    const initial = openBot();
    // Only mark read when the bot is actually unread so switching bots does not broadcast WatchBots.
    if (initial?.unread === true) {
      void client.readBot(botId);
    }

    let seen = initial !== undefined;
    let previousStatus = initial?.status;

    return client.bots.subscribe(() => {
      const bot = openBot();
      const justArrived = !seen && bot !== undefined;
      seen = seen || bot !== undefined;
      const turnEnded = previousStatus !== "idle" && bot?.status === "idle";
      previousStatus = bot?.status;
      if ((justArrived || turnEnded) && bot?.unread === true) {
        void client.readBot(botId);
      }
    });
  });

  return null;
}

/** Closes the pull request pane of another bot when a bot opens, because that pull request belongs to the other chat. */
function CloseOtherPull({ botId }: { botId: BotId }) {
  useMountEffect(() => {
    const open = openPullRequestNow();
    if (open !== null && open.botId !== botId) {
      closePullRequest();
    }
  });

  return null;
}

/**
 * Brings the right column to the width of the pane that shows, or closes it. The key mounts it on
 * each change of pane, so each change moves the column once.
 */
function PaneSizer({
  pane,
  width,
  panel,
}: {
  pane: Pane | null;
  width: number;
  panel: ReturnType<typeof usePanelRef>;
}) {
  useMountEffect(() => {
    // The group takes the limits of the new pane after this render, so the resize waits a frame.
    const frame = requestAnimationFrame(() => {
      if (pane === null) {
        panel.current?.collapse();
      } else {
        panel.current?.resize(width);
      }
    });

    return () => cancelAnimationFrame(frame);
  });

  return null;
}

/** Forgets a bot that is gone, for example deleted on another device, and goes home. */
function LeaveMissingBot() {
  const navigate = useNavigate();

  useMountEffect(() => {
    saveLastBot(null);
    void navigate({ to: "/", replace: true });
  });

  return null;
}

function BotPage() {
  const botId = Route.useParams().botId as BotId;

  // To open a bot is to read it. The key reads each bot that opens.
  return (
    <>
      <ReadOpenBot key={botId} botId={botId} />
      <CloseOtherPull key={`pull-${botId}`} botId={botId} />
      <BotView botId={botId} />
    </>
  );
}

function BotView({ botId }: { botId: BotId }) {
  const { message: jumpTo, at: jumpSequence } = Route.useSearch();
  const navigate = useNavigate();
  const bots = useStore(client.bots);
  const bot = bots.find((candidate) => candidate.id === botId);
  const wide = useMediaQuery(WIDE_WINDOW);
  const reduceMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const panel = usePanelRef();
  const openPull = useOpenPullRequest();
  const shownPull = openPull?.botId === botId ? openPull : null;
  // The pane opens as the operator left it. On a narrow window it would cover the chat, so it starts closed there.
  const [detailsOpen, setDetailsOpen] = useState(() => wide && readPaneOpen(DETAILS_OPEN_KEY));
  // A pull request takes the column from the details. The details come back only by the bot pill.
  let pane: Pane | null = null;
  if (shownPull !== null) {
    pane = "pull";
  } else if (detailsOpen) {
    pane = "details";
  }

  // The content stays mounted while the column closes, and leaves when the column is gone.
  const [mountedPane, setMountedPane] = useState(pane);
  const [lastPull, setLastPull] = useState<OpenPullRequest | null>(shownPull);
  // The column animates only when it opens, closes, swaps or resets. During a drag it follows the pointer at once.
  const [animating, setAnimating] = useState(false);
  // The pane renders with the width after the last drag. The ref follows the pointer, so a drag does not render the whole page on each move.
  const [settledWidths, setSettledWidths] = useState(() => ({
    details: readPaneWidth(DETAILS_WIDTH_KEY, DEFAULT_DETAILS_WIDTH),
    pull: readPaneWidth(PULL_WIDTH_KEY, DEFAULT_PULL_WIDTH),
  }));
  const widths = useRef(settledWidths);
  const [previousPane, setPreviousPane] = useState(pane);

  if (shownPull !== null && shownPull !== lastPull) {
    setLastPull(shownPull);
  }

  if (previousPane !== pane) {
    setPreviousPane(pane);
    if (pane !== null) {
      setMountedPane(pane);
    }

    // A pull request closes the details, so closing it leaves the column closed.
    if (pane === "pull" && detailsOpen) {
      setDetailsOpen(false);
    }

    // A narrow window slides the pane with CSS alone. Without the animation no transition ends, so the content leaves at once.
    if (wide && reduceMotion && pane === null) {
      setMountedPane(null);
    }

    if (wide && !reduceMotion) {
      setAnimating(true);
    }
  }

  // A bot that the operator just created asks for its instructions in its thread, with the caret there.
  const [createdBotId, setCreatedBotId] = useState<BotId | null>(null);
  if (takeCreatedBot(botId)) {
    setCreatedBotId(botId);
  }

  /** Opens the details, or closes them when they show. They take the place of a pull request. */
  const toggleDetails = () => {
    const open = pane !== "details";
    if (shownPull !== null) {
      closePullRequest();
    }

    setDetailsOpen(open);
    savePaneOpen(DETAILS_OPEN_KEY, open);
  };

  /** Opens the details, where the bot's screen is, and asks the screen to open its take-over window. */
  const openScreen = () => {
    if (pane !== "details") {
      toggleDetails();
    }

    screenRequest.set(() => botId);
  };

  // The bot is gone, for example deleted on another device, so the app forgets it and goes home.
  if (bots.length > 0 && bot === undefined) {
    return <LeaveMissingBot />;
  }

  // The bot list arrives a moment after the page opens.
  if (bot === undefined) {
    return null;
  }

  // The limits of the pane that shows, or of the one that is closing.
  const sizedPane = pane ?? mountedPane ?? "details";
  const limits = PANE_LIMITS[sizedPane];

  /** Brings the pane back to its default width, as a double-click on the divider does in most apps. */
  const resetPaneWidth = () => {
    if (Math.round(panel.current?.getSize().inPixels ?? 0) === limits.defaultWidth) {
      return;
    }

    widths.current = { ...widths.current, [sizedPane]: limits.defaultWidth };
    setSettledWidths(widths.current);
    savePaneWidth(limits.key, limits.defaultWidth);
    if (!reduceMotion) {
      setAnimating(true);
    }

    panel.current?.resize(limits.defaultWidth);
  };

  const followPaneWidth = ({ inPixels }: PanelSize) => {
    // The sizes during an animation are steps on the way, not a width that the operator chose.
    if (animating) {
      return;
    }

    // A drag past the minimum width closes the pane.
    if (inPixels === 0 && pane === "pull") {
      closePullRequest();
    } else if (inPixels === 0 && pane === "details") {
      setDetailsOpen(false);
      savePaneOpen(DETAILS_OPEN_KEY, false);
    }

    if (inPixels === 0 || pane === null) {
      return;
    }

    widths.current = { ...widths.current, [pane]: inPixels };
    savePaneWidth(PANE_LIMITS[pane].key, inPixels);
  };

  const finishTransition = (event: TransitionEvent) => {
    const columnMoved = event.propertyName === "flex-grow";
    const paneSlid =
      (event.target as Element).id === "bot-details" &&
      SLIDE_TRANSITIONS.includes(event.propertyName);

    if (columnMoved) {
      setAnimating(false);
    }

    if ((columnMoved || paneSlid) && pane === null) {
      setMountedPane(null);
    }
  };

  // Without `min-w-0`, one long line in the thread makes this column wider than the window.
  const chat = (
    <section className="relative flex h-full min-h-0 min-w-0 flex-1 flex-col">
      {/* The header floats over the thread, which fades out below it. A scroll over the header still reaches the thread. */}
      <header className="window-drag pointer-events-none absolute inset-x-0 top-0 z-10 grid h-19 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-start px-3 pt-2.5 *:pointer-events-auto">
        <Button
          variant="ghost"
          size="icon"
          aria-label="All bots"
          // The arrow centers on the character, not on the whole stack.
          className="mt-1 md:hidden"
          nativeButton={false}
          render={<Link to="/" />}
        >
          <ArrowLeftIcon />
        </Button>

        <Button
          variant="ghost"
          aria-expanded={pane === "details"}
          aria-controls="bot-details"
          // Only the name pill has a surface, so only the pill tints on hover.
          className="col-start-2 h-auto flex-col gap-0 rounded-xl p-0 hover:bg-transparent aria-expanded:bg-transparent dark:hover:bg-transparent"
          onClick={toggleDetails}
          // The chunk of the details pane loads when the operator reaches for the pill, not with the page.
          onPointerEnter={() => void loadBotDetailsPane()}
          onFocus={() => void loadBotDetailsPane()}
        >
          <Character shape={bot.shape} color={bot.color} mood={bot.status} size={40} />
          <span className="relative -mt-1.5 flex h-6 max-w-[40vw] items-center rounded-full bg-secondary px-2 text-[13px] font-medium text-secondary-foreground transition-colors duration-150 ease-out group-hover/button:bg-[color-mix(in_oklch,var(--secondary),var(--foreground)_5%)]">
            <span className="truncate">{bot.name}</span>
          </span>
        </Button>
      </header>

      {/* The key gives each bot its own chat state, such as the draft. */}
      <Chat
        key={botId}
        botId={botId}
        botName={bot.name}
        justCreated={createdBotId === botId}
        jumpTo={jumpTo}
        jumpSequence={jumpSequence}
        onJumped={() =>
          void navigate({ to: "/bots/$botId", params: { botId }, search: {}, replace: true })
        }
        onOpenScreen={openScreen}
      />
    </section>
  );

  let paneContent = null;
  if (mountedPane === "pull" && lastPull !== null) {
    paneContent = (
      <Suspense fallback={paneLoading}>
        <PullRequestPane open={lastPull} onClose={closePullRequest} />
      </Suspense>
    );
  } else if (mountedPane === "details") {
    paneContent = (
      <Suspense fallback={paneLoading}>
        <BotDetailsPane bot={bot} onClose={toggleDetails} />
      </Suspense>
    );
  }

  // On a narrow window the pane has no column. It slides over the chat.
  if (!wide) {
    return (
      <div onTransitionEnd={finishTransition} className="relative h-full min-h-0 overflow-hidden">
        {chat}

        <aside
          id="bot-details"
          inert={pane === null}
          className={`absolute inset-y-0 right-0 z-20 w-full overflow-hidden bg-background transition-[translate,opacity] duration-300 ease-drawer motion-reduce:duration-200 ${mountedPane === "pull" ? "" : "sm:w-72"} ${
            pane !== null
              ? ""
              : "translate-x-full motion-reduce:translate-x-0 motion-reduce:opacity-0"
          }`}
        >
          <div className="flex h-full w-full flex-col border-l">{paneContent}</div>
        </aside>
      </div>
    );
  }

  return (
    // On a wide window the pane is a column that grows, so the chat makes room at the same pace.
    <ResizablePanelGroup
      onTransitionEnd={finishTransition}
      onLayoutChanged={() => setSettledWidths(widths.current)}
      className={animating ? "*:transition-[flex-grow] *:duration-300 *:ease-drawer" : ""}
    >
      <ResizablePanel id="chat" minSize={360}>
        {chat}
      </ResizablePanel>
      <ResizableHandle
        disabled={pane === null}
        disableDoubleClick
        onDoubleClick={resetPaneWidth}
        className={pane === null ? "invisible" : ""}
      />
      {/* The pane keeps its width in pixels when the window changes size. */}
      <ResizablePanel
        id="details"
        panelRef={panel}
        collapsible
        collapsedSize={0}
        defaultSize={pane === null ? 0 : settledWidths[pane]}
        minSize={limits.min}
        maxSize={limits.max}
        groupResizeBehavior="preserve-pixel-size"
        onResize={followPaneWidth}
      >
        <aside
          id="bot-details"
          inert={pane === null}
          className="h-full w-full overflow-hidden bg-background"
        >
          {/* While the column grows or shrinks, the content keeps its width, so it does not reflow on each frame. */}
          <div
            className="flex h-full flex-col"
            style={{ width: animating ? settledWidths[sizedPane] : "100%" }}
          >
            {paneContent}
          </div>
        </aside>
      </ResizablePanel>
      <PaneSizer
        key={pane ?? "closed"}
        pane={pane}
        width={settledWidths[sizedPane]}
        panel={panel}
      />
    </ResizablePanelGroup>
  );
}
