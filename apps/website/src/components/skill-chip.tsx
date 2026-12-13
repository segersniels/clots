import { BoxIcon } from "lucide-react";

/** Shows the name of a skill as the chip that a message in the app shows, from `ReferenceChip` in apps/web. */
export function SkillChip({ name }: { name: string }) {
  return (
    <span className="inline-flex items-baseline gap-1 rounded-md bg-current/15 px-1 font-medium">
      <BoxIcon className="size-3.5 shrink-0 translate-y-0.5" aria-hidden />
      {name}
    </span>
  );
}
