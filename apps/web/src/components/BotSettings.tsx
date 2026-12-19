import { Character } from "@clots/character";
import type { BotId, BotSummary } from "@clots/contracts";
import { Maximize2Icon } from "lucide-react";
import { useEffectEvent, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { runsOnText, useBotServer } from "@/hooks/use-bot-server";
import { useMountEffect } from "@/hooks/use-mount-effect";

import { client } from "../client.ts";
import { CharacterPicker } from "./CharacterPicker.tsx";
import { ComposerField, type ComposerFieldHandle } from "./ComposerField.tsx";
import { Dialog, DIALOG_CHIP_FIELD, THIN_SCROLLBAR } from "./Dialog.tsx";

/**
 * The ground of a form field with skill and bot chips: the filled surface of the details pane. It
 * sits around the scroller, so the fade of the scroller takes only the text. It lights up for the
 * text and not for a button in its corner.
 */
const CHIP_FIELD_GROUND =
  "rounded-xl bg-muted/60 transition-[background-color,box-shadow] duration-150 has-[.ProseMirror:focus]:bg-muted has-[.ProseMirror:focus]:ring-1 has-[.ProseMirror:focus]:ring-ring/40";

/**
 * Scrolls a tall text field. The text fades at each end that hides more of it. Each use adds the
 * scroll padding that keeps the line of the caret out of the fade, for the browser and, as a caret
 * margin, for the editor.
 */
const FADED_SCROLLER = "scroll-fade-y scroll-fade-6 overflow-y-auto";

/** The height of the text, in px, that fills the instructions field: its `max-h-60` without its `py-3`. */
const FULL_TEXT_HEIGHT = 216;

/** The scroll padding of the instructions field, in px: the fade at the top, and the expand button at the bottom. */
const PANE_CARET_MARGIN = { top: 24, bottom: 40 };

/** The scroll padding of the instructions dialog, in px: the fade at each end. */
const DIALOG_CARET_MARGIN = { top: 24, bottom: 24 };

/** What an empty instructions field shows, in the pane and in the dialog. */
const INSTRUCTIONS_PLACEHOLDER = "What this bot does and how it behaves";

/** The label row of a section in the details pane. Its text lines up with the group labels of the bot list. */
export const PANE_LABEL = "flex h-7 items-center px-1 text-[0.8125rem] text-muted-foreground";

/** The line that a section in the details pane shows while it has no rows. It sits on the label line. */
export const PANE_EMPTY = "px-1 text-[0.8125rem] leading-5 text-muted-foreground";

/** Caps the picker of a pane field at about six rows, so it covers at most the row above and never its label. */
export const CHIP_PICKER_CLASSES = "max-h-[13.5rem]";

/**
 * Shows the character and the name of a bot. A click on either one edits it. A clone has the look of
 * the bot that it mirrors, so only its name is editable.
 */
export function BotIdentity({ bot }: { bot: BotSummary }) {
  const server = useBotServer(bot.id);

  const character = <Character shape={bot.shape} color={bot.color} mood={bot.status} size={64} />;

  return (
    <section className="flex flex-col items-center gap-1.5">
      {bot.clonedFrom !== null && <div className="p-2">{character}</div>}
      {bot.clonedFrom === null && (
        <Popover>
          <PopoverTrigger
            aria-label="Edit character"
            className="rounded-2xl p-2 outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            {character}
          </PopoverTrigger>
          <PopoverContent className="w-80 p-4">
            <CharacterPicker
              color={bot.color}
              shape={bot.shape}
              onColorChange={(color) => client.updateBot(bot.id, { color })}
              onShapeChange={(shape) => client.updateBot(bot.id, { shape })}
            />
          </PopoverContent>
        </Popover>
      )}

      <BotNameField bot={bot} className="h-8 text-base font-medium md:text-base" />
      {server.shown && (
        <p className="text-[0.8125rem] text-muted-foreground">{runsOnText(server)}</p>
      )}
    </section>
  );
}

/**
 * Shows a bot's name as text that the operator can edit in place. It saves when the field loses
 * focus or on Enter. `className` sets the size of the text.
 */
export function BotNameField({ bot, className }: { bot: BotSummary; className: string }) {
  const [name, setName] = useState(bot.name);

  const saveName = () => {
    const trimmed = name.trim();

    // A bot always has a name, so an empty field goes back to the saved one.
    if (trimmed === "") {
      return setName(bot.name);
    }

    if (trimmed !== bot.name) {
      void client.updateBot(bot.id, { name: trimmed });
    }
  };

  return (
    <Input
      value={name}
      onChange={(event) => setName(event.target.value)}
      onBlur={saveName}
      onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
      aria-label="Name"
      className={`w-auto max-w-full border-transparent bg-transparent text-center shadow-none field-sizing-content hover:bg-muted dark:bg-transparent ${className}`}
    />
  );
}

/** How long the instructions field shows its ring after a save from another place, such as the thread of a new bot. */
const FLASH_MS = 900;

/** The instruction fields on screen, so that a save from another place can point the operator at them. */
const instructionFlashes = new Map<BotId, () => void>();

/** Makes the instructions field of the bot, if the details pane shows it, light up once. */
export const flashInstructions = (botId: BotId) => instructionFlashes.get(botId)?.();

/**
 * Lets the operator edit the instructions of a bot. The bot reads them when its next session starts.
 * Long instructions also open in a dialog. A clone shows the instructions of the bot that it mirrors
 * in the same place, but they are not editable there, and it hides the section when there are none.
 */
export function BotInstructions({ bot }: { bot: BotSummary }) {
  const [instructions, setInstructions] = useState(bot.instructions);
  const [flashing, setFlashing] = useState(false);
  const [overflowing, setOverflowing] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const field = useRef<ComposerFieldHandle>(null);
  const expandedField = useRef<ComposerFieldHandle>(null);
  const textAtExpand = useRef(instructions);
  const isClone = bot.clonedFrom !== null;

  const saveInstructions = () => {
    // A clone follows its bot, so it never saves.
    if (!isClone && instructions.trim() !== bot.instructions) {
      void client.updateBot(bot.id, { instructions: instructions.trim() });
    }
  };

  const syncField = useEffectEvent((saved: string) => {
    if (saved !== instructions.trim()) {
      setInstructions(saved);
      field.current?.setText(saved);
      expandedField.current?.setText(saved);
    }
  });

  /** Shows or closes the dialog. Both fields write the same text, and the pane takes it over when the dialog closes. */
  const changeExpanded = (open: boolean) => {
    setExpanded(open);

    if (open) {
      textAtExpand.current = instructions;

      return;
    }

    // The field writes its markdown in its own way, so text that did not change stays as it was.
    if (instructions !== textAtExpand.current) {
      field.current?.setText(instructions);
      saveInstructions();
    }
  };

  // The instructions can change in another place, such as the thread of a new bot.
  useMountEffect(() => {
    let lastSaved = bot.instructions;

    return client.bots.subscribe(() => {
      const saved = client.bots.get().find((candidate) => candidate.id === bot.id)?.instructions;

      if (saved !== undefined && saved !== lastSaved) {
        lastSaved = saved;
        syncField(saved);
      }
    });
  });

  useMountEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;

    instructionFlashes.set(bot.id, () => {
      setFlashing(true);

      // A save during the ring does not make it last longer.
      if (timer !== undefined) {
        return;
      }

      timer = setTimeout(() => {
        timer = undefined;
        setFlashing(false);
      }, FLASH_MS);
    });

    return () => {
      instructionFlashes.delete(bot.id);
      clearTimeout(timer);
    };
  });

  if (isClone && bot.instructions.trim() === "") {
    return null;
  }

  return (
    <section className="flex flex-col gap-1">
      <h2 className={PANE_LABEL}>Instructions</h2>
      <div
        className={`relative ${isClone ? "rounded-xl bg-muted/60" : CHIP_FIELD_GROUND} ${flashing ? "ring-2 ring-attention/50" : ""}`}
      >
        <ComposerField
          ref={field}
          botId={bot.clonedFrom ?? bot.id}
          label="Instructions"
          placeholder={isClone ? "" : INSTRUCTIONS_PLACEHOLDER}
          initialText={bot.instructions}
          onTextChange={setInstructions}
          onBlur={saveInstructions}
          autoFocus={false}
          readOnly={isClone}
          caretMargin={PANE_CARET_MARGIN}
          className={`${FADED_SCROLLER} max-h-60 ${isClone ? "" : "min-h-16"} scroll-pt-6 scroll-pb-10 scrollbar-none [&_.ProseMirror]:px-3.5 [&_.ProseMirror]:py-3 ${overflowing ? "[&_.ProseMirror]:pb-10" : ""}`}
          pickerClassName={CHIP_PICKER_CLASSES}
          // The size leaves out the padding, because the padding follows the result.
          onTextResize={(text) => setOverflowing(text.height > FULL_TEXT_HEIGHT)}
        />
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Expand instructions"
          inert={!overflowing}
          // The text scrolls under the button, so its hover ground stays opaque.
          className={`absolute right-1.5 bottom-1.5 rounded-full bg-background text-muted-foreground transition-[opacity,background-color,color,scale] duration-150 hover:bg-[color-mix(in_oklch,var(--background),var(--foreground)_5%)] motion-reduce:transition-none dark:hover:bg-[color-mix(in_oklch,var(--background),var(--foreground)_5%)] ${overflowing ? "" : "opacity-0"}`}
          onClick={() => changeExpanded(true)}
        >
          <Maximize2Icon className="size-3.5" />
        </Button>
      </div>

      {/* The reference picker reaches past the top edge of the dialog, so the dialog does not clip. The field caps its height, so the dialog always fits. */}
      <Dialog
        title="Instructions"
        open={expanded}
        onOpenChange={changeExpanded}
        className="overflow-visible sm:max-w-[520px]"
      >
        <div className={`relative mt-4 ${isClone ? "rounded-xl bg-muted/45" : DIALOG_CHIP_FIELD}`}>
          <ComposerField
            ref={expandedField}
            botId={bot.clonedFrom ?? bot.id}
            label="Instructions"
            placeholder={isClone ? "" : INSTRUCTIONS_PLACEHOLDER}
            initialText={instructions}
            onTextChange={setInstructions}
            onBlur={saveInstructions}
            autoFocus="start"
            readOnly={isClone}
            caretMargin={DIALOG_CARET_MARGIN}
            // The gutter for the scrollbar is 10 px wide, so `pr-1` makes the right inset equal to the left one.
            className={`${FADED_SCROLLER} ${THIN_SCROLLBAR} h-[min(60dvh,520px)] scroll-py-6 [scrollbar-gutter:stable] [&_.ProseMirror]:min-h-full [&_.ProseMirror]:pr-1 [&_.ProseMirror]:pl-3.5 [&_.ProseMirror]:py-3 [&_.ProseMirror]:leading-[1.55]`}
            // The picker ends 8 px below the top of the window, above this centered dialog.
            pickerClassName="z-10 max-h-[min(13.5rem,calc((100dvh-min(60dvh,520px))/2+6px))]"
          />
        </div>
      </Dialog>
    </section>
  );
}
