import { cn } from "cn";
import { XIcon } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";

import { Button } from "@/components/ui/button";

// oxlint-disable-next-line no-restricted-imports -- This is the dialog that the rest of the app uses.
import {
  Dialog as DialogRoot,
  DialogClose,
  DialogContent,
  DialogFooter as FooterRow,
  DialogHeader as HeaderRow,
  DialogTitle,
} from "@/components/ui/dialog";

export { DialogTitle };

/** The filled look of a dialog field. It matches the instructions field in the details pane. */
export const FILLED_FIELD =
  "rounded-xl border-transparent bg-muted/60 transition-[background-color,box-shadow] duration-150 focus-visible:border-transparent focus-visible:bg-muted focus-visible:ring-1 focus-visible:ring-ring/40 dark:bg-muted/60 dark:focus-visible:bg-muted";

/** The filled look of a field in a dialog that edits an item of the details pane, such as a skill or a routine. */
export const DIALOG_FIELD = `${FILLED_FIELD} bg-muted/45 dark:bg-muted/45 dark:focus-visible:bg-muted text-[14px] md:text-[14px]`;

/** The look of DIALOG_FIELD for a field with chips. The focus sits in the editor inside it, so the field reacts to focus within. */
export const DIALOG_CHIP_FIELD =
  "rounded-xl bg-muted/45 text-[14px] transition-[background-color,box-shadow] duration-150 focus-within:bg-muted focus-within:ring-1 focus-within:ring-ring/40";

/** A thin scrollbar thumb that stays inside the rounded corners of a dialog field, with no arrows and no track. */
export const THIN_SCROLLBAR =
  "[&::-webkit-scrollbar]:w-2.5 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:border-[3px] [&::-webkit-scrollbar-thumb]:border-solid [&::-webkit-scrollbar-thumb]:border-transparent [&::-webkit-scrollbar-thumb]:bg-foreground/25 [&::-webkit-scrollbar-thumb]:bg-clip-padding [&::-webkit-scrollbar-track]:my-2";

/**
 * Shows a dialog in the look of the app: the header with the title and the close button, the padding
 * and the height limit. Every dialog uses it, unless it has a layout of its own, such as the search.
 * Without a `title`, the children render the header themselves, such as the views of New bot.
 */
export function Dialog({
  title,
  open,
  onOpenChange,
  children,
  className = "sm:max-w-[440px]",
}: {
  title?: string;
  open: boolean;
  onOpenChange: NonNullable<ComponentProps<typeof DialogRoot>["onOpenChange"]>;
  children: ReactNode;
  className?: string;
}) {
  return (
    <DialogRoot open={open} onOpenChange={onOpenChange}>
      {/* On a phone the dialog keeps 16 px on each side and scrolls when it does not fit. A hidden view waits 16 px to the side, so the sides clip. */}
      <DialogContent
        showCloseButton={false}
        className={cn(
          "flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-x-hidden overflow-y-auto rounded-2xl px-6 py-5",
          className,
        )}
      >
        {title !== undefined && (
          <DialogHeader>
            <DialogTitle className="mr-auto text-[15px] font-semibold">{title}</DialogTitle>
          </DialogHeader>
        )}
        {children}
      </DialogContent>
    </DialogRoot>
  );
}

/** The header row of a dialog. The close button sits in it, so it lines up with the title. */
export function DialogHeader({ children }: { children: ReactNode }) {
  return (
    <HeaderRow className="relative z-10 h-7 flex-row items-center gap-2">
      {children}
      <DialogClose
        render={<Button variant="ghost" size="icon-sm" className="-mr-1.5 text-muted-foreground" />}
      >
        <XIcon />
        <span className="sr-only">Close</span>
      </DialogClose>
    </HeaderRow>
  );
}

/**
 * Ends a dialog with Cancel and the button that submits it. `children`, such as a project select,
 * goes at the left. On a phone the footer stacks: the children, then the button that submits, then Cancel.
 */
export function DialogFooter({
  submitLabel,
  disabled,
  children,
  className = "mt-[30px]",
}: {
  /** The text of the submit button, or the text with a spinner while it works. */
  submitLabel: ReactNode;
  disabled: boolean;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <FooterRow
      className={`mx-0 mb-0 ${className} flex-col rounded-none border-t-0 bg-transparent p-0 sm:flex-row`}
    >
      {children}
      <DialogClose
        render={<Button type="button" variant="ghost" className="order-2 sm:order-none" />}
      >
        Cancel
      </DialogClose>
      <Button type="submit" disabled={disabled} className="order-1 sm:order-none">
        {submitLabel}
      </Button>
    </FooterRow>
  );
}
