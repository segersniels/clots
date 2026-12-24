import { cn } from "cn";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";

/** One row of the picker: a skill or a bot. */
export interface PickerItem {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly icon: ReactNode;
  /** The name in the text, when it is not the listed name, such as `Engineer (Site)`. */
  readonly mention?: string;
}

/** Scrolls the active row into view when it becomes the active row. */
function scrollIntoView(row: HTMLElement | null) {
  row?.scrollIntoView({ block: "nearest" });
}

/**
 * Lists the skills or bots that match what the operator types after `$`, `/` or `@`. It sits above
 * the composer, which keeps the focus and handles the keys, so a click must not take the focus.
 */
export function ReferencePicker({
  open,
  label,
  items,
  activeIndex,
  emptyText,
  onPick,
  onHover,
  className,
}: {
  open: boolean;
  label: string;
  items: ReadonlyArray<PickerItem>;
  activeIndex: number;
  emptyText: string;
  onPick: (item: PickerItem) => void;
  onHover: (index: number) => void;
  className?: string | undefined;
}) {
  return (
    <div
      role="listbox"
      aria-label={label}
      data-open={open}
      className={cn(
        "absolute inset-x-0 bottom-full mb-2 max-h-72 overflow-y-auto rounded-xl border bg-popover p-1 text-popover-foreground shadow-md transition-[opacity,translate] duration-150 ease-out data-[open=false]:pointer-events-none data-[open=false]:translate-y-1 data-[open=false]:opacity-0 motion-reduce:data-[open=false]:translate-y-0",
        className,
      )}
    >
      {items.length === 0 && (
        <p className="px-2.5 py-2 text-[0.8125rem] text-muted-foreground">{emptyText}</p>
      )}
      {items.map((item, index) => (
        <Button
          key={item.id}
          variant="ghost"
          role="option"
          aria-selected={index === activeIndex}
          // The keys move the active row, so it must stay in view.
          ref={index === activeIndex ? scrollIntoView : undefined}
          tabIndex={-1}
          onMouseDown={(event) => {
            event.preventDefault();
            onPick(item);
          }}
          onMouseMove={() => onHover(index)}
          // The keys move the highlight row by row. A fade would leave the last row lit behind it, like a menu that lags.
          className="h-auto w-full justify-start gap-2 rounded-lg px-2.5 py-1.5 text-left font-normal transition-none aria-selected:bg-accent"
        >
          {item.icon}
          <span className="shrink-0 font-medium">{item.name}</span>
          <span className="min-w-0 truncate text-[0.8125rem] text-muted-foreground">
            {item.description}
          </span>
        </Button>
      ))}
    </div>
  );
}
