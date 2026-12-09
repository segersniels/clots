import type { BotSummary } from "@clots/contracts";
import { XIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";

import { BotIdentity, BotInstructions } from "./BotSettings.tsx";
import { BotSkills } from "./BotSkills.tsx";
import { BrowserPane } from "./BrowserPane.tsx";
import { ModelSelect } from "./ModelPicker.tsx";
import { Routines } from "./Routines.tsx";

/**
 * The right-hand details column for a bot: model selector, identity, live browser preview,
 * instructions, skills, and routines. Loaded lazily when the operator opens the details pane.
 */
export function BotDetailsPane({ bot, onClose }: { bot: BotSummary; onClose: () => void }) {
  return (
    <>
      <header className="window-drag flex h-13 shrink-0 items-center justify-between px-3">
        <ModelSelect bot={bot} />
        <Button
          variant="secondary"
          size="icon"
          aria-label="Close details"
          className="rounded-full"
          onClick={onClose}
        >
          <XIcon />
        </Button>
      </header>

      <ScrollArea className="min-h-0 flex-1">
        <div className="flex flex-col gap-5 px-3 pb-4">
          {/* The screen brings its own space above it, so a closed screen leaves no gap under the name. */}
          <div>
            <BotIdentity key={bot.id} bot={bot} />
            <BrowserPane key={`browser-${bot.id}`} botId={bot.id} botName={bot.name} />
          </div>
          <BotInstructions key={`instructions-${bot.id}`} bot={bot} />
          <BotSkills key={`skills-${bot.id}`} bot={bot} />
          <Routines bot={bot} />
        </div>
      </ScrollArea>
    </>
  );
}
