import { MoreHorizontalIcon, PencilIcon, Trash2Icon } from "lucide-react";
import { useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useMountEffect } from "@/hooks/use-mount-effect";

import { Collapse } from "./Collapse.tsx";

/** How long a removed row or an open list takes to close. It matches the Collapse transition. */
export const CLOSE_MS = 200;

/**
 * Closes the row of an item before the server deletes the item. Returns the ids of the rows that
 * close, and the function that removes an item.
 */
export function useRemoveWithCollapse(deleteItem: (id: string) => Promise<unknown>) {
  const [removing, setRemoving] = useState<ReadonlySet<string>>(new Set());

  const remove = (id: string) => {
    setRemoving((ids) => new Set(ids).add(id));
    setTimeout(() => {
      void deleteItem(id).finally(() =>
        setRemoving((ids) => {
          const next = new Set(ids);
          next.delete(id);

          return next;
        }),
      );
    }, CLOSE_MS);
  };

  return [removing, remove] as const;
}

/**
 * Shows one item of a details pane as a filled row. It opens on mount, so a new item eases in, and it
 * closes while `removing`. A click opens the editor, and the menu edits or deletes the item. A
 * read-only row only shows its content.
 */
export function PaneRow({
  removing,
  readOnly,
  actionsLabel,
  className,
  menuItems,
  onEdit,
  onRemove,
  children,
}: {
  removing: boolean;
  readOnly: boolean;
  actionsLabel: string;
  /** The transition and the hover fill of the editable row. */
  className: string;
  /** The menu items between Edit and Delete. */
  menuItems?: ReactNode;
  onEdit: () => void;
  onRemove: () => void;
  children: ReactNode;
}) {
  const [shown, setShown] = useState(false);

  // The row mounts closed and opens on the next frame, so a new item eases in.
  useMountEffect(() => {
    const frame = requestAnimationFrame(() => setShown(true));

    return () => cancelAnimationFrame(frame);
  });

  if (readOnly) {
    return (
      <Collapse open={shown && !removing}>
        <div className="pb-1">
          <div className="grid grid-cols-[18px_minmax(0,1fr)] items-center gap-x-2.5 gap-y-px rounded-xl bg-muted/60 py-2 pr-2.5 pl-2.5">
            {children}
          </div>
        </div>
      </Collapse>
    );
  }

  return (
    <Collapse open={shown && !removing}>
      <div className="pb-1">
        <div
          className={`group grid grid-cols-[minmax(0,1fr)_28px] items-center rounded-xl bg-muted/60 pr-1.5 ${className}`}
        >
          <button
            type="button"
            onClick={onEdit}
            className="grid grid-cols-[18px_minmax(0,1fr)] items-center gap-x-2.5 gap-y-px rounded-xl py-2 pl-2.5 text-left outline-none focus-visible:ring-1 focus-visible:ring-ring/40"
          >
            {children}
          </button>
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={actionsLabel}
                  className="text-muted-foreground data-popup-open:bg-muted data-popup-open:text-foreground group-hover:hover:bg-background/60"
                />
              }
            >
              <MoreHorizontalIcon />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-36">
              <DropdownMenuItem onClick={onEdit}>
                <PencilIcon />
                Edit
              </DropdownMenuItem>
              {menuItems}
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onClick={onRemove}>
                <Trash2Icon />
                Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </Collapse>
  );
}
