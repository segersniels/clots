import type { BotSummary } from "@clots/contracts";

import { PICKER_ROOM, ReferencePickerDock } from "@/components/reference-picker";
import { Sheet, SheetBody, SheetField, SheetReferenceArea } from "@/components/ui/sheet";
import { Text } from "@/components/ui/text";
import { useCssVariable } from "@/hooks/use-css-variable";
import { BotSkills } from "@/screens/bot-skills";
import { ComputerCard } from "@/screens/browser";
import { Routines } from "@/screens/routines";
import type { Server } from "@/utils/server";
import { translucent } from "@/utils/translucent";

import { BotIdentity } from "./bot-identity";
import { useBotInstructions } from "./bot-instructions";
import { ModelSelect } from "./model-select";

/** The most height of the instructions. Longer instructions scroll in their field, so the skills and the routines stay near. */
const INSTRUCTIONS_MAX_HEIGHT = 240;

/**
 * Shows the details of one bot in a sheet over its thread, in the order of the details pane of the
 * web client: who it is, its screen while that is live, its instructions, its skills and its routines.
 */
export function BotDetails({ server, bot }: { server: Server; bot: BotSummary }) {
  const { client } = server;
  const instructions = useBotInstructions(client, bot);
  const muted = useCssVariable("--muted");
  const isClone = bot.clonedFrom !== null;

  return (
    <Sheet>
      <SheetBody keyboardRoom={instructions.picker.open ? PICKER_ROOM : 16}>
        <BotIdentity client={client} bot={bot} />
        <ModelSelect client={client} bot={bot} />
        <ComputerCard key={`${server.origin}:${bot.id}`} server={server} bot={bot} inline />

        {!isClone && (
          <SheetField label="Instructions">
            <SheetReferenceArea
              {...instructions.fieldProps}
              accessibilityLabel="Instructions"
              placeholder="What this bot does and how it behaves"
              maxHeight={INSTRUCTIONS_MAX_HEIGHT}
            />
          </SheetField>
        )}

        {/* A clone shows the instructions of the bot that it mirrors as text. */}
        {isClone && bot.instructions.trim() !== "" && (
          <SheetField label="Instructions">
            <Text
              selectable
              className="rounded-xl px-3.5 py-3 text-[15px] leading-[22px] text-foreground"
              style={{ backgroundColor: translucent(muted, 0.6) }}
            >
              {bot.instructions}
            </Text>
          </SheetField>
        )}

        <BotSkills server={server} bot={bot} />
        <Routines server={server} bot={bot} />
      </SheetBody>
      <ReferencePickerDock picker={instructions.picker} />
    </Sheet>
  );
}
