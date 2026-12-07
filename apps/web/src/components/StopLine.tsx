import { formatDuration } from "@clots/client-runtime";
import type { BotId } from "@clots/contracts";
import { CircleStopIcon, TriangleAlertIcon } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { TraceIcon, TraceLine, TraceTitle } from "@/components/ui/trace";
import { useMountEffect } from "@/hooks/use-mount-effect";

import { client, useStore } from "../client.ts";

/** Shows the time since a moment, and counts on each second. */
function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(Date.now);

  useMountEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);

    return () => clearInterval(timer);
  });

  return (
    <span className="shrink-0 text-muted-foreground tabular-nums">
      {formatDuration(now - since)}
    </span>
  );
}

/**
 * Shows a Stop that has not finished above the composer, with the time since Stop. When processes
 * of the bot still run after Stop closed its session, the line offers Force stop. A stuck process
 * ignores Stop.
 */
export function StopLine({ botId }: { botId: BotId }) {
  const stop = useStore(client.thread(botId)).live.stop ?? null;
  const [forcing, setForcing] = useState(false);

  // A new Stop that does not answer gets its own Force stop.
  if (stop?.state !== "unresponsive" && forcing) {
    setForcing(false);
  }

  if (stop === null) {
    return null;
  }

  const unresponsive = stop.state === "unresponsive";

  return (
    <div className="flex min-h-6 min-w-0 items-center gap-2 pr-2.5 pb-2 pl-1 transition-opacity duration-150 starting:opacity-0 motion-reduce:transition-none">
      <TraceLine className="flex-1 gap-1.5 text-[0.8125rem] text-foreground">
        <TraceIcon className="size-3.5">
          {unresponsive ? (
            <TriangleAlertIcon className="text-amber-600 dark:text-amber-400" />
          ) : (
            <CircleStopIcon />
          )}
        </TraceIcon>
        <TraceTitle className="shrink-0">
          {unresponsive ? "Not responding to Stop" : "Stopping"}
        </TraceTitle>
        {unresponsive && (
          <span className="min-w-0 truncate text-muted-foreground">
            Force stop kills its processes.
          </span>
        )}
      </TraceLine>
      <Elapsed since={stop.requestedAt} />
      {unresponsive && (
        <Button
          variant="secondary"
          size="xs"
          disabled={forcing}
          className="rounded-full"
          onClick={() => {
            setForcing(true);
            void client.forceStopBot(botId);
          }}
        >
          {forcing ? "Force stopping…" : "Force stop"}
        </Button>
      )}
    </div>
  );
}
